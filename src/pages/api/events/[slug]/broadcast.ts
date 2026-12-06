import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../../lib/cf-env";
import { getSessionUser } from "../../../../lib/session";
import { canManageEvent } from "../../../../lib/rbac";
import { sendEmail } from "../../../../lib/email";
import { escapeHtml, formatEventDateRange, formatSimpleMarkdown } from "../../../../lib/validation";
import { writeAuditLog } from "../../../../lib/audit";
import type { EventRecord, RegistrationRecord } from "../../../../lib/types";

export const prerender = false;

export const POST: APIRoute = async ({ params, request, url }) => {
  const env = await getRuntimeEnv();
  const user = await getSessionUser(request, env);
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const slug = params.slug?.trim() || "";
  const event = await env.DB.prepare("SELECT * FROM events WHERE slug = ?1")
    .bind(slug)
    .first<EventRecord>();
  if (!event) return Response.json({ error: "Event not found." }, { status: 404 });

  if (!canManageEvent(user, event.chapter_code)) {
    return Response.json({ error: "Forbidden." }, { status: 403 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    subject?: string;
    messageMd?: string;
    audience?: "confirmed" | "all_active" | "waitlisted";
  };

  const subject = (body.subject || "").trim();
  const messageMd = (body.messageMd || "").trim();
  if (subject.length < 3 || subject.length > 160) {
    return Response.json({ error: "Subject must be 3–160 characters." }, { status: 400 });
  }
  if (messageMd.length < 5 || messageMd.length > 6000) {
    return Response.json({ error: "Message must be 5–6000 characters." }, { status: 400 });
  }

  const audience = body.audience || "confirmed";
  const statusFilter =
    audience === "waitlisted"
      ? "status = 'waitlisted'"
      : audience === "all_active"
        ? "status IN ('confirmed', 'checked_in', 'pending', 'waitlisted')"
        : "status IN ('confirmed', 'checked_in')";

  const res = await env.DB.prepare(
    `SELECT id, full_name, email, ticket_code FROM registrations WHERE event_id = ?1 AND ${statusFilter} LIMIT 200`,
  )
    .bind(event.id)
    .all<Pick<RegistrationRecord, "id" | "full_name" | "email" | "ticket_code">>();

  const recipients = res.results ?? [];
  if (recipients.length === 0) {
    return Response.json({ error: "No recipients match the selected audience." }, { status: 400 });
  }

  const eventUrl = `${url.origin}/events/${encodeURIComponent(event.slug)}`;
  const when = formatEventDateRange(event.starts_at, event.ends_at, event.timezone);
  const bodyHtml = formatSimpleMarkdown(messageMd);

  let sentCount = 0;
  let failedCount = 0;
  const providerCounts: Record<string, number> = {};
  let lastError = "";

  for (const r of recipients) {
    const emailRes = await sendEmail(
      env,
      {
        to: r.email,
        toName: r.full_name,
        category: "events-broadcast",
        subject: `${event.title} — ${subject}`,
        text: [
          `Hi ${r.full_name},`,
          "",
          messageMd,
          "",
          `Event: ${event.title}`,
          `When: ${when}`,
          `Where: ${event.location_text}`,
          `Ticket Code: ${r.ticket_code}`,
          `Details: ${eventUrl}`,
        ].join("\n"),
        html: `
          <div style="font-family: Figtree, Arial, sans-serif; color: #2B1D12; max-width: 580px; margin: 0 auto; padding: 24px; background: #FFFBF3; border: 1px solid #D8BE9C;">
            <p style="font-family: monospace; font-size: 12px; letter-spacing: 0.1em; color: #B04E17; text-transform: uppercase;">I-GYM GeoHive · Event Update</p>
            <h2 style="margin: 8px 0 12px;">${escapeHtml(event.title)}</h2>
            <p>Hi ${escapeHtml(r.full_name)},</p>
            <div>${bodyHtml}</div>
            <hr style="border: 0; border-top: 1px solid #D8BE9C; margin: 18px 0;" />
            <p style="font-size: 13px; color: #5F4A38;">
              <strong>When:</strong> ${escapeHtml(when)}<br/>
              <strong>Where:</strong> ${escapeHtml(event.location_text)}<br/>
              <strong>Ticket:</strong> <code>${escapeHtml(r.ticket_code)}</code> ·
              <a href="${escapeHtml(eventUrl)}">Event Page</a>
            </p>
          </div>
        `,
      },
      "broadcast",
    );

    if (emailRes.ok) {
      sentCount += 1;
      const p = emailRes.provider || "unknown";
      providerCounts[p] = (providerCounts[p] || 0) + 1;
    } else {
      failedCount += 1;
      lastError = emailRes.attempts.map((a) => `${a.provider}: ${a.error}`).join("; ");
    }
  }

  await writeAuditLog(env, {
    actorId: user.id,
    actorEmail: user.email,
    action: "event.broadcast_sent",
    targetType: "event",
    targetId: event.id,
    metadata: { audience, total: recipients.length, sentCount, failedCount, providerCounts },
  });

  return Response.json({
    ok: sentCount > 0,
    total: recipients.length,
    sentCount,
    failedCount,
    providerCounts,
    lastError: failedCount > 0 ? lastError : undefined,
  });
};
