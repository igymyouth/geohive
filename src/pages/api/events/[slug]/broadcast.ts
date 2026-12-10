import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../../lib/cf-env";
import { requireFeatureAccess } from "../../../../lib/features-server";
import { canManageEvent } from "../../../../lib/rbac";
import { sendEmail } from "../../../../lib/email";
import { formatEventDateRange } from "../../../../lib/validation";
import { createTicketToken } from "../../../../lib/tickets";
import { buildEventBroadcastEmail } from "../../../../lib/events-email";
import { writeAuditLog } from "../../../../lib/audit";
import type { EventRecord, RegistrationRecord } from "../../../../lib/types";

export const prerender = false;

export const POST: APIRoute = async ({ params, request, url }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "events");
  if (!gate.ok) return gate.response;
  const user = gate.user;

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

  const subject = String(body.subject ?? "").trim();
  const messageMd = String(body.messageMd ?? "").trim();
  if (
    body.audience !== undefined &&
    body.audience !== "confirmed" &&
    body.audience !== "all_active" &&
    body.audience !== "waitlisted"
  ) {
    return Response.json({ error: "Invalid audience." }, { status: 400 });
  }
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
    `SELECT id, full_name, email, ticket_code FROM registrations WHERE event_id = ?1 AND ${statusFilter} LIMIT 201`,
  )
    .bind(event.id)
    .all<Pick<RegistrationRecord, "id" | "full_name" | "email" | "ticket_code">>();

  const fetched = res.results ?? [];
  const truncated = fetched.length > 200;
  const recipients = fetched.slice(0, 200);
  if (recipients.length === 0) {
    return Response.json({ error: "No recipients match the selected audience." }, { status: 400 });
  }

  const eventUrl = `${url.origin}/events/${encodeURIComponent(event.slug)}`;
  const when = formatEventDateRange(event.starts_at, event.ends_at, event.timezone);

  let sentCount = 0;
  let failedCount = 0;
  const providerCounts: Record<string, number> = {};

  for (const r of recipients) {
    let passUrl = eventUrl;
    if (env.TICKET_SIGNING_SECRET && env.TICKET_SIGNING_SECRET.length >= 16) {
      const token = await createTicketToken(
        { regId: r.id, eventId: event.id, ticketCode: r.ticket_code },
        env.TICKET_SIGNING_SECRET,
      );
      passUrl = `${url.origin}/events/${encodeURIComponent(event.slug)}/pass?t=${encodeURIComponent(token)}`;
    }

    const rendered = buildEventBroadcastEmail({
      origin: url.origin,
      eventSlug: event.slug,
      eventTitle: event.title,
      when,
      locationText: event.location_text,
      recipientName: r.full_name,
      ticketCode: r.ticket_code,
      subject,
      messageMd,
      passUrl,
      senderAddress: env.EMAIL_FROM_ADDRESS,
    });

    const emailRes = await sendEmail(
      env,
      {
        to: r.email,
        toName: r.full_name,
        category: "events-broadcast",
        subject: rendered.subject,
        text: rendered.text,
        html: rendered.html,
      },
      "broadcast",
    );

    if (emailRes.ok) {
      sentCount += 1;
      const p = emailRes.provider || "unknown";
      providerCounts[p] = (providerCounts[p] || 0) + 1;
    } else {
      failedCount += 1;
    }
  }

  await writeAuditLog(env, {
    actorId: user.id,
    actorEmail: user.email,
    action: "event.broadcast_sent",
    targetType: "event",
    targetId: event.id,
    metadata: { audience, total: recipients.length, truncated, sentCount, failedCount, providerCounts },
  });

  return Response.json({
    ok: sentCount > 0,
    total: recipients.length,
    truncated,
    sentCount,
    failedCount,
    providerCounts,
  });
};
