import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../../lib/cf-env";
import { requireFeatureAccess } from "../../../../lib/features-server";
import { canManageEvent } from "../../../../lib/rbac";
import { queueEmails, type QueueEmailMessage } from "../../../../lib/email-outbox";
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

  // Email Oracle: queueing human-authored mail requires the `email`
  // capability, granted only by a privileged (Core Admin) role. Without it
  // the requester cannot even queue — nothing is sent or stored.
  if (!gate.capabilities.email) {
    return Response.json(
      {
        error:
          "Email capability is disabled for your account. Ask a Core Admin to turn on emailing (People & roles) before sending event email.",
      },
      { status: 403 },
    );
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

  const campaignId = `camp_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const messages: QueueEmailMessage[] = [];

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

    messages.push({
      to: r.email,
      toName: r.full_name,
      category: "events-broadcast",
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html,
      relatedType: "event",
      relatedId: event.id,
    });
  }

  // Email Oracle: the campaign is queued whole, nothing is sent yet. A Core
  // Admin approves/rejects it in the Email Oracle panel (one campaign
  // approval sends every row via Brevo/Resend), and the ops inbox gets the
  // transactional queue alert.
  const queued = await queueEmails(env, url.origin, user, "broadcast", messages, { campaignId });

  await writeAuditLog(env, {
    actorId: user.id,
    actorEmail: user.email,
    action: "event.broadcast_queued",
    targetType: "event",
    targetId: event.id,
    metadata: {
      audience,
      total: recipients.length,
      truncated,
      queuedCount: queued.count,
      campaignId: queued.campaignId,
      alertOk: queued.alertOk,
    },
  });

  return Response.json({
    ok: true,
    queued: true,
    total: recipients.length,
    truncated,
    queuedCount: queued.count,
    sentCount: 0,
    failedCount: 0,
    providerCounts: {},
    campaignId: queued.campaignId,
    alertOk: queued.alertOk,
  });
};
