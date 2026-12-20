import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../../lib/cf-env";
import { requireFeatureAccess } from "../../../../lib/features-server";
import { canManageEvent, hasAllChapterScope, isCoreAdmin } from "../../../../lib/rbac";
import { externalRegistrationError, sanitizeExternalUrl } from "../../../../lib/validation";
import { writeAuditLog } from "../../../../lib/audit";
import type { EventRecord, RegistrationRecord } from "../../../../lib/types";

export const prerender = false;

export const GET: APIRoute = async ({ params, request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "events");
  if (!gate.ok) return gate.response;
  const user = gate.user;

  const slug = params.slug?.trim();
  const event = await env.DB.prepare("SELECT * FROM events WHERE slug = ?1")
    .bind(slug || "")
    .first<EventRecord>();
  if (!event) return Response.json({ error: "Event not found" }, { status: 404 });

  if (!canManageEvent(user, event.chapter_code)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  const regs = await env.DB.prepare(
    "SELECT * FROM registrations WHERE event_id = ?1 ORDER BY created_at DESC LIMIT 500",
  )
    .bind(event.id)
    .all<RegistrationRecord>();

  return Response.json(
    { event, registrations: regs.results ?? [] },
    { headers: { "cache-control": "no-store" } },
  );
};

export const PATCH: APIRoute = async ({ params, request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "events");
  if (!gate.ok) return gate.response;
  const user = gate.user;

  const slug = params.slug?.trim();
  const event = await env.DB.prepare("SELECT * FROM events WHERE slug = ?1")
    .bind(slug || "")
    .first<EventRecord>();
  if (!event) return Response.json({ error: "Event not found" }, { status: 404 });

  if (!canManageEvent(user, event.chapter_code)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = (await request.json().catch(() => ({}))) as Partial<{
    title: string;
    summary: string;
    descriptionMd: string;
    eventType: EventRecord["event_type"];
    chapterCode: string | null;
    locationText: string;
    isVirtual: boolean;
    startsAt: string;
    endsAt: string | null;
    timezone: string;
    registrationRequired: boolean;
    registrationMode: EventRecord["registration_mode"];
    externalUrl: string | null;
    capacity: number | null;
    published: boolean;
  }>;

  const nextTitle = body.title !== undefined ? body.title.trim() : event.title;
  if (nextTitle.length < 3 || nextTitle.length > 140) {
    return Response.json({ error: "Title must be 3–140 characters." }, { status: 400 });
  }

  let nextStartsAt = event.starts_at;
  if (body.startsAt !== undefined) {
    const parsedStart = new Date(String(body.startsAt));
    if (Number.isNaN(parsedStart.getTime())) {
      return Response.json({ error: "Valid ISO start date/time is required." }, { status: 400 });
    }
    nextStartsAt = parsedStart.toISOString();
  }

  let nextEndsAt: string | null = event.ends_at;
  if (body.endsAt === null || body.endsAt === "") {
    nextEndsAt = null;
  } else if (body.endsAt !== undefined) {
    const parsedEnd = new Date(String(body.endsAt));
    if (Number.isNaN(parsedEnd.getTime())) {
      return Response.json({ error: "Valid ISO end date/time is required." }, { status: 400 });
    }
    nextEndsAt = parsedEnd.toISOString();
  }

  if (nextEndsAt && new Date(nextEndsAt).getTime() < new Date(nextStartsAt).getTime()) {
    return Response.json({ error: "End date/time must be on or after the start date/time." }, { status: 400 });
  }

  let nextCapacity = event.capacity;
  if (body.capacity !== undefined) {
    if (body.capacity === null || String(body.capacity).trim() === "") {
      nextCapacity = null;
    } else {
      const parsedCapacity = Number(body.capacity);
      if (!Number.isFinite(parsedCapacity) || parsedCapacity <= 0) {
        return Response.json({ error: "Capacity must be a positive number." }, { status: 400 });
      }
      nextCapacity = Math.floor(parsedCapacity);
    }
    if (nextCapacity !== null && nextCapacity < event.registered_count) {
      return Response.json(
        { error: "Capacity cannot be below the current registered count." },
        { status: 400 },
      );
    }
  }

  if (body.timezone !== undefined && String(body.timezone).trim() !== "") {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: String(body.timezone).trim() });
    } catch {
      return Response.json({ error: "Invalid timezone." }, { status: 400 });
    }
  }

  const validTypes = new Set(["flagship", "workshop", "outreach", "webinar", "fieldtrip"]);
  const nextEventType =
    body.eventType && validTypes.has(body.eventType) ? body.eventType : event.event_type;

  const nextChapterCode =
    hasAllChapterScope(user) && body.chapterCode !== undefined
      ? body.chapterCode && /^[a-z]{2}$/i.test(body.chapterCode.trim())
        ? body.chapterCode.trim().toLowerCase()
        : null
      : event.chapter_code;

  const validModes = new Set(["open", "approval", "closed", "external"]);
  const nextRegistrationMode =
    body.registrationMode && validModes.has(body.registrationMode)
      ? body.registrationMode
      : event.registration_mode;

  const nextRegistrationRequired =
    body.registrationRequired !== undefined
      ? body.registrationRequired
        ? 1
        : 0
      : event.registration_required;

  let nextExternalUrl = event.external_url;
  if (body.externalUrl !== undefined) {
    const parsed = sanitizeExternalUrl(body.externalUrl);
    if (!parsed.ok) {
      return Response.json({ error: parsed.error }, { status: 400 });
    }
    nextExternalUrl = parsed.value;
  }

  const externalError = externalRegistrationError(
    nextRegistrationMode,
    nextExternalUrl,
    nextRegistrationRequired,
  );
  if (externalError) {
    return Response.json({ error: externalError }, { status: 400 });
  }

  await env.DB.prepare(
    `UPDATE events
     SET title = ?1,
         summary = ?2,
         description_md = ?3,
         event_type = ?4,
         chapter_code = ?5,
         location_text = ?6,
         is_virtual = ?7,
         starts_at = ?8,
         ends_at = ?9,
         timezone = ?10,
         registration_required = ?11,
         registration_mode = ?12,
         external_url = ?13,
         capacity = ?14,
         published = ?15,
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE id = ?16`,
  )
    .bind(
      nextTitle,
      body.summary !== undefined ? body.summary.trim().slice(0, 400) : event.summary,
      body.descriptionMd !== undefined ? body.descriptionMd.trim().slice(0, 10000) : event.description_md,
      nextEventType,
      nextChapterCode,
      body.locationText !== undefined ? body.locationText.trim().slice(0, 200) : event.location_text,
      body.isVirtual !== undefined ? (body.isVirtual ? 1 : 0) : event.is_virtual,
      nextStartsAt,
      nextEndsAt,
      body.timezone !== undefined ? body.timezone.trim().slice(0, 64) || "UTC" : event.timezone,
      nextRegistrationRequired,
      nextRegistrationMode,
      nextExternalUrl,
      nextCapacity,
      body.published !== undefined ? (body.published ? 1 : 0) : event.published,
      event.id,
    )
    .run();

  await writeAuditLog(env, {
    actorId: user.id,
    actorEmail: user.email,
    action: "event.updated",
    targetType: "event",
    targetId: event.id,
    metadata: {
      slug: event.slug,
      published: body.published,
      registrationRequired: body.registrationRequired,
    },
  });

  const updated = await env.DB.prepare("SELECT * FROM events WHERE id = ?1")
    .bind(event.id)
    .first<EventRecord>();
  return Response.json({ event: updated });
};

export const DELETE: APIRoute = async ({ params, request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "events");
  if (!gate.ok) return gate.response;
  const user = gate.user;

  const slug = params.slug?.trim();
  const event = await env.DB.prepare("SELECT * FROM events WHERE slug = ?1")
    .bind(slug || "")
    .first<EventRecord>();
  if (!event) return Response.json({ error: "Event not found" }, { status: 404 });

  if (!canManageEvent(user, event.chapter_code)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  await env.DB.prepare("DELETE FROM events WHERE id = ?1").bind(event.id).run();
  await writeAuditLog(env, {
    actorId: user.id,
    actorEmail: user.email,
    action: "event.deleted",
    targetType: "event",
    targetId: event.id,
    metadata: { slug: event.slug },
  });

  return Response.json({ ok: true });
};
