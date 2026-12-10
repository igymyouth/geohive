import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../../lib/cf-env";
import { verifyTicketToken } from "../../../../lib/tickets";
import { writeAuditLog } from "../../../../lib/audit";
import type { EventRecord, RegistrationRecord } from "../../../../lib/types";

export const prerender = false;

export const POST: APIRoute = async ({ params, request }) => {
  const env = await getRuntimeEnv();
  const body = (await request.json().catch(() => ({}))) as { token?: string; action?: string };
  const token = body.token?.trim();

  if (!token || !env.TICKET_SIGNING_SECRET) {
    return Response.json({ error: "Invalid ticket token." }, { status: 400 });
  }

  const claims = await verifyTicketToken(token, env.TICKET_SIGNING_SECRET);
  if (!claims) {
    return Response.json({ error: "Ticket token expired or invalid." }, { status: 403 });
  }

  const event = await env.DB.prepare("SELECT * FROM events WHERE id = ?1 AND slug = ?2")
    .bind(claims.eventId, params.slug || "")
    .first<EventRecord>();
  if (!event) return Response.json({ error: "Event not found." }, { status: 404 });

  const reg = await env.DB.prepare("SELECT * FROM registrations WHERE id = ?1 AND event_id = ?2")
    .bind(claims.regId, event.id)
    .first<RegistrationRecord>();
  if (!reg) return Response.json({ error: "Registration not found." }, { status: 404 });
  if (claims.ticketCode !== reg.ticket_code) {
    return Response.json({ error: "Ticket token does not match this registration." }, { status: 403 });
  }

  if (body.action === "cancel" && reg.status !== "cancelled") {
    const wasSeated = reg.status === "confirmed" || reg.status === "checked_in";
    const cancelRes = await env.DB.prepare(
      `UPDATE registrations
       SET status = 'cancelled', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE id = ?1 AND status = ?2`,
    )
      .bind(reg.id, reg.status)
      .run();
    if ((cancelRes.meta?.changes ?? 0) === 0) {
      return Response.json({ ok: true, status: reg.status });
    }

    if (wasSeated) {
      await env.DB.prepare(
        `UPDATE events
         SET registered_count = MAX(0, registered_count - 1),
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?1`,
      )
        .bind(event.id)
        .run();
    }
    await writeAuditLog(env, {
      actorId: null,
      actorEmail: reg.email,
      action: "registration.cancelled_via_pass",
      targetType: "registration",
      targetId: reg.id,
      metadata: { eventSlug: event.slug, previousStatus: reg.status },
    });
    return Response.json({ ok: true, status: "cancelled" });
  }

  return Response.json({ ok: true, status: reg.status });
};
