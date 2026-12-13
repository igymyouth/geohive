import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../../../lib/cf-env";
import { requireFeatureAccess } from "../../../../../lib/features-server";
import { canManageEvent } from "../../../../../lib/rbac";
import { createTicketToken } from "../../../../../lib/tickets";
import { queueEmails, type QueueEmailMessage } from "../../../../../lib/email-outbox";
import { escapeHtml, formatEventDateRange } from "../../../../../lib/validation";
import { writeAuditLog } from "../../../../../lib/audit";
import type { EventRecord, RegistrationRecord } from "../../../../../lib/types";

export const prerender = false;

const VALID_STATUSES = new Set<RegistrationRecord["status"]>([
  "confirmed",
  "waitlisted",
  "pending",
  "cancelled",
  "checked_in",
]);

function occupiesSeat(status: RegistrationRecord["status"]): boolean {
  return status === "confirmed" || status === "checked_in";
}

export const PATCH: APIRoute = async ({ params, request, url }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "events");
  if (!gate.ok) return gate.response;
  const user = gate.user;

  const slug = params.slug?.trim() || "";
  const regId = params.id?.trim() || "";

  const event = await env.DB.prepare("SELECT * FROM events WHERE slug = ?1")
    .bind(slug)
    .first<EventRecord>();
  if (!event) return Response.json({ error: "Event not found." }, { status: 404 });

  if (!canManageEvent(user, event.chapter_code)) {
    return Response.json({ error: "Forbidden." }, { status: 403 });
  }

  const reg = await env.DB.prepare("SELECT * FROM registrations WHERE id = ?1 AND event_id = ?2")
    .bind(regId, event.id)
    .first<RegistrationRecord>();
  if (!reg) return Response.json({ error: "Registration not found." }, { status: 404 });

  const body = (await request.json().catch(() => ({}))) as {
    status?: RegistrationRecord["status"];
    resendPass?: boolean;
  };

  let nextStatus = reg.status;
  if (body.status && VALID_STATUSES.has(body.status) && body.status !== reg.status) {
    const wasSeated = occupiesSeat(reg.status);
    const willBeSeated = occupiesSeat(body.status);

    // Conditional status update first: concurrent triage/cancel on the same
    // registration cannot double-adjust the seat counter.
    const statusRes = await env.DB.prepare(
      `UPDATE registrations
       SET status = ?1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE id = ?2 AND status = ?3`,
    )
      .bind(body.status, reg.id, reg.status)
      .run();
    if ((statusRes.meta?.changes ?? 0) === 0) {
      return Response.json(
        { error: "Registration was modified concurrently; reload and retry." },
        { status: 409 },
      );
    }
    nextStatus = body.status;

    if (!wasSeated && willBeSeated) {
      // Atomic capacity guard: the increment only lands when a seat is
      // actually free, so concurrent triage cannot overbook the event.
      const inc = await env.DB.prepare(
        `UPDATE events
         SET registered_count = registered_count + 1,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?1 AND (capacity IS NULL OR registered_count < capacity)`,
      )
        .bind(event.id)
        .run();
      if ((inc.meta?.changes ?? 0) === 0) {
        await env.DB.prepare(
          `UPDATE registrations
           SET status = ?1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
           WHERE id = ?2 AND status = ?3`,
        )
          .bind(reg.status, reg.id, body.status)
          .run();
        return Response.json({ error: "Event is at capacity." }, { status: 409 });
      }
    } else if (wasSeated && !willBeSeated) {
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
      actorId: user.id,
      actorEmail: user.email,
      action: "registration.status_updated",
      targetType: "registration",
      targetId: reg.id,
      metadata: { eventSlug: event.slug, from: reg.status, to: nextStatus },
    });
  }

  let emailResult: {
    ok: boolean;
    queued?: boolean;
    provider: string | null;
    outboxId?: string;
    error?: string;
  } | null = null;
  if (body.resendPass || (nextStatus === "confirmed" && reg.status !== "confirmed")) {
    let passUrl = `${url.origin}/events/${encodeURIComponent(event.slug)}`;
    if (env.TICKET_SIGNING_SECRET && env.TICKET_SIGNING_SECRET.length >= 16) {
      const token = await createTicketToken(
        { regId: reg.id, eventId: event.id, ticketCode: reg.ticket_code },
        env.TICKET_SIGNING_SECRET,
      );
      passUrl = `${url.origin}/events/${encodeURIComponent(event.slug)}/pass?t=${encodeURIComponent(token)}`;
    }
    const when = formatEventDateRange(event.starts_at, event.ends_at, event.timezone);
    const emailMessage: QueueEmailMessage = {
        to: reg.email,
        toName: reg.full_name,
        category: "events",
        subject: `Registration Update (${nextStatus}): ${event.title}`,
        text: [
          `Hi ${reg.full_name},`,
          "",
          `Your registration status for "${event.title}" is now: ${nextStatus.toUpperCase()}.`,
          `When: ${when}`,
          `Where: ${event.location_text}`,
          `Ticket Code: ${reg.ticket_code}`,
          `Event Pass: ${passUrl}`,
        ].join("\n"),
        html: `
          <div style="font-family: Figtree, Arial, sans-serif; color: #2B1D12; max-width: 560px; margin: 0 auto; padding: 24px; background: #FFFBF3; border: 1px solid #D8BE9C;">
            <p style="font-family: monospace; font-size: 12px; letter-spacing: 0.1em; color: #B04E17; text-transform: uppercase;">I-GYM GeoHive · Registration Update</p>
            <h2 style="margin: 8px 0 12px;">${escapeHtml(event.title)}</h2>
            <p>Hi ${escapeHtml(reg.full_name)},</p>
            <p>Your registration status is now: <strong>${escapeHtml(nextStatus.toUpperCase())}</strong>.</p>
            <p><strong>When:</strong> ${escapeHtml(when)}<br/>
               <strong>Where:</strong> ${escapeHtml(event.location_text)}<br/>
               <strong>Ticket Code:</strong> <code>${escapeHtml(reg.ticket_code)}</code></p>
            <p style="margin: 18px 0;">
              <a href="${escapeHtml(passUrl)}" style="display: inline-block; padding: 10px 18px; background: #B04E17; color: #fff; text-decoration: none; font-weight: 600;">Open Event Pass</a>
            </p>
          </div>
        `,
    };

    // Email Oracle: coordinator-triggered event mail queues for Core Admin
    // approval and requires the `email` capability. The status change itself
    // above is not blocked — only the email is. Without the capability the
    // mail is neither sent nor queued.
    if (!gate.capabilities.email) {
      emailResult = {
        ok: false,
        queued: false,
        provider: null,
        error: "Email capability disabled for your account (ask a Core Admin to turn on emailing).",
      };
      await writeAuditLog(env, {
        actorId: user.id,
        actorEmail: user.email,
        action: "registration.email_blocked",
        targetType: "registration",
        targetId: reg.id,
        metadata: { eventSlug: event.slug, status: nextStatus, resendPass: Boolean(body.resendPass) },
      });
    } else {
      try {
        const queued = await queueEmails(env, url.origin, user, "transactional", [
          { ...emailMessage, relatedType: "registration", relatedId: reg.id },
        ]);
        emailResult = { ok: true, queued: true, provider: null, outboxId: queued.ids[0] };
        await env.DB.prepare(
          `UPDATE registrations
           SET email_delivery_status = 'pending',
               email_provider_used = NULL,
               updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
          WHERE id = ?1`,
        )
          .bind(reg.id)
          .run();
        await writeAuditLog(env, {
          actorId: user.id,
          actorEmail: user.email,
          action: "registration.email_queued",
          targetType: "registration",
          targetId: reg.id,
          metadata: {
            eventSlug: event.slug,
            status: nextStatus,
            resendPass: Boolean(body.resendPass),
            outboxId: queued.ids[0] ?? null,
            alertOk: queued.alertOk,
          },
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error("registration email queue failed:", err);
        emailResult = {
          ok: false,
          queued: false,
          provider: null,
          error: "Failed to queue email for approval.",
        };
        await writeAuditLog(env, {
          actorId: user.id,
          actorEmail: user.email,
          action: "registration.email_queue_failed",
          targetType: "registration",
          targetId: reg.id,
          metadata: { eventSlug: event.slug, status: nextStatus, error: msg.slice(0, 200) },
        });
      }
    }
  }

  const updated = await env.DB.prepare("SELECT * FROM registrations WHERE id = ?1")
    .bind(reg.id)
    .first<RegistrationRecord>();

  return Response.json({ registration: updated, emailResult });
};
