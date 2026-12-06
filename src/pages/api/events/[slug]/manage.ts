import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../../lib/cf-env";
import { getSessionUser } from "../../../../lib/session";
import { canManageEvent } from "../../../../lib/rbac";
import { writeAuditLog } from "../../../../lib/audit";
import type { EventRecord, RegistrationRecord } from "../../../../lib/types";

export const prerender = false;

export const GET: APIRoute = async ({ params, request }) => {
  const env = await getRuntimeEnv();
  const user = await getSessionUser(request, env);
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });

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
  const user = await getSessionUser(request, env);
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });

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
    locationText: string;
    isVirtual: boolean;
    startsAt: string;
    endsAt: string | null;
    registrationMode: EventRecord["registration_mode"];
    capacity: number | null;
    published: boolean;
  }>;

  const nextTitle = body.title !== undefined ? body.title.trim() : event.title;
  if (nextTitle.length < 3 || nextTitle.length > 140) {
    return Response.json({ error: "Title must be 3–140 characters." }, { status: 400 });
  }

  const nextStartsAt =
    body.startsAt !== undefined
      ? !Number.isNaN(new Date(body.startsAt).getTime())
        ? new Date(body.startsAt).toISOString()
        : event.starts_at
      : event.starts_at;

  await env.DB.prepare(
    `UPDATE events
     SET title = ?1,
         summary = ?2,
         description_md = ?3,
         location_text = ?4,
         is_virtual = ?5,
         starts_at = ?6,
         registration_mode = ?7,
         capacity = ?8,
         published = ?9,
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE id = ?10`,
  )
    .bind(
      nextTitle,
      body.summary !== undefined ? body.summary.trim().slice(0, 400) : event.summary,
      body.descriptionMd !== undefined ? body.descriptionMd.trim().slice(0, 10000) : event.description_md,
      body.locationText !== undefined ? body.locationText.trim().slice(0, 200) : event.location_text,
      body.isVirtual !== undefined ? (body.isVirtual ? 1 : 0) : event.is_virtual,
      nextStartsAt,
      body.registrationMode !== undefined ? body.registrationMode : event.registration_mode,
      body.capacity !== undefined ? body.capacity : event.capacity,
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
    metadata: { slug: event.slug, published: body.published },
  });

  const updated = await env.DB.prepare("SELECT * FROM events WHERE id = ?1")
    .bind(event.id)
    .first<EventRecord>();
  return Response.json({ event: updated });
};

export const DELETE: APIRoute = async ({ params, request }) => {
  const env = await getRuntimeEnv();
  const user = await getSessionUser(request, env);
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });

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
