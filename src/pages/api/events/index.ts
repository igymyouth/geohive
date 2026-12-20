import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { requireFeatureAccess } from "../../../lib/features-server";
import { canCreateEvent, hasAllChapterScope, isCoreAdmin } from "../../../lib/rbac";
import {
  externalRegistrationError,
  normalizeChapterCode,
  normalizeSlug,
  sanitizeExternalUrl,
} from "../../../lib/validation";
import { writeAuditLog } from "../../../lib/audit";
import type { EventRecord } from "../../../lib/types";

export const prerender = false;

export const GET: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "events");
  if (!gate.ok) return gate.response;
  const user = gate.user;

  let rows: EventRecord[] = [];
  if (hasAllChapterScope(user)) {
    const res = await env.DB.prepare("SELECT * FROM events ORDER BY starts_at DESC LIMIT 200").all<EventRecord>();
    rows = res.results ?? [];
  } else if (user.chapterCode) {
    const res = await env.DB.prepare(
      "SELECT * FROM events WHERE published = 1 OR chapter_code = ?1 ORDER BY starts_at DESC LIMIT 200",
    )
      .bind(user.chapterCode)
      .all<EventRecord>();
    rows = res.results ?? [];
  } else {
    const res = await env.DB.prepare(
      "SELECT * FROM events WHERE published = 1 ORDER BY starts_at DESC LIMIT 200",
    ).all<EventRecord>();
    rows = res.results ?? [];
  }

  return Response.json({ events: rows }, { headers: { "cache-control": "no-store" } });
};

export const POST: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "events");
  if (!gate.ok) return gate.response;
  const user = gate.user;

  const body = (await request.json().catch(() => ({}))) as {
    title?: string;
    slug?: string;
    summary?: string;
    descriptionMd?: string;
    eventType?: EventRecord["event_type"];
    chapterCode?: string | null;
    locationText?: string;
    isVirtual?: boolean;
    startsAt?: string;
    endsAt?: string | null;
    timezone?: string;
    registrationRequired?: boolean;
    registrationMode?: EventRecord["registration_mode"];
    externalUrl?: string | null;
    capacity?: number | null;
    published?: boolean;
  };

  const title = String(body.title ?? "").trim();
  const slug = normalizeSlug(String(body.slug ?? "") || title);
  const chapterCode = normalizeChapterCode(body.chapterCode);
  const startsAt = String(body.startsAt ?? "").trim();
  if (body.timezone !== undefined && String(body.timezone).trim() !== "") {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: String(body.timezone).trim() });
    } catch {
      return Response.json({ error: "Invalid timezone." }, { status: 400 });
    }
  }

  if (title.length < 3 || title.length > 140) {
    return Response.json({ error: "Title must be 3–140 characters." }, { status: 400 });
  }
  if (!slug || slug.length < 3) {
    return Response.json({ error: "Valid slug is required." }, { status: 400 });
  }
  if (!startsAt || Number.isNaN(new Date(startsAt).getTime())) {
    return Response.json({ error: "Valid ISO start date/time is required." }, { status: 400 });
  }

  let endsAtIso: string | null = null;
  if (body.endsAt !== undefined && body.endsAt !== null && String(body.endsAt).trim() !== "") {
    const endsDate = new Date(String(body.endsAt));
    if (Number.isNaN(endsDate.getTime())) {
      return Response.json({ error: "Valid ISO end date/time is required." }, { status: 400 });
    }
    if (endsDate.getTime() < new Date(startsAt).getTime()) {
      return Response.json({ error: "End date/time must be on or after the start date/time." }, { status: 400 });
    }
    endsAtIso = endsDate.toISOString();
  }

  if (!canCreateEvent(user, chapterCode)) {
    return Response.json(
      { error: "Forbidden: your role can only create events for your assigned chapter." },
      { status: 403 },
    );
  }

  const id = `evt_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const validTypes = new Set(["flagship", "workshop", "outreach", "webinar", "fieldtrip"]);
  const eventType = validTypes.has(body.eventType || "") ? body.eventType! : "workshop";
  const regRequired = body.registrationRequired === false ? 0 : 1;
  const validModes = new Set(["open", "approval", "closed", "external"]);
  const regMode = validModes.has(body.registrationMode || "") ? body.registrationMode! : "open";
  let capacity: number | null = null;
  if (body.capacity !== undefined && body.capacity !== null && String(body.capacity).trim() !== "") {
    const parsedCapacity = Number(body.capacity);
    if (!Number.isFinite(parsedCapacity) || parsedCapacity <= 0) {
      return Response.json({ error: "Capacity must be a positive number." }, { status: 400 });
    }
    capacity = Math.floor(parsedCapacity);
  }

  const externalUrl = sanitizeExternalUrl(body.externalUrl);
  if (!externalUrl.ok) {
    return Response.json({ error: externalUrl.error }, { status: 400 });
  }

  const externalError = externalRegistrationError(regMode, externalUrl.value, regRequired);
  if (externalError) {
    return Response.json({ error: externalError }, { status: 400 });
  }

  try {
    await env.DB.prepare(
      `INSERT INTO events (
         id, slug, title, summary, description_md, event_type, chapter_code,
         location_text, is_virtual, starts_at, ends_at, timezone,
         registration_required, registration_mode, external_url, capacity, published, created_by
       ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18)`,
    )
      .bind(
        id,
        slug,
        title,
        (body.summary || "").trim().slice(0, 400),
        (body.descriptionMd || "").trim().slice(0, 10000),
        eventType,
        chapterCode,
        (body.locationText || "Online").trim().slice(0, 200),
        body.isVirtual === false ? 0 : 1,
        new Date(startsAt).toISOString(),
        endsAtIso,
        (body.timezone || "UTC").trim().slice(0, 64),
        regRequired,
        regMode,
        externalUrl.value,
        capacity,
        body.published ? 1 : 0,
        user.id,
      )
      .run();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("UNIQUE")) {
      return Response.json({ error: `An event with slug "${slug}" already exists.` }, { status: 409 });
    }
    throw err;
  }

  await writeAuditLog(env, {
    actorId: user.id,
    actorEmail: user.email,
    action: "event.created",
    targetType: "event",
    targetId: id,
    metadata: { slug, title, chapterCode },
  });

  const created = await env.DB.prepare("SELECT * FROM events WHERE id = ?1").bind(id).first<EventRecord>();
  return Response.json({ event: created }, { status: 201 });
};
