import { escapeHtml, formatSimpleMarkdown } from "./validation";

export interface EventBroadcastEmailInput {
  origin: string;
  eventSlug: string;
  eventTitle: string;
  when: string;
  locationText: string;
  recipientName: string;
  ticketCode: string;
  subject: string;
  messageMd: string;
  passUrl: string;
  senderAddress?: string;
}

export function buildEventBroadcastEmail(input: EventBroadcastEmailInput): {
  subject: string;
  text: string;
  html: string;
} {
  const origin = input.origin.replace(/\/+$/, "");
  const eventUrl = `${origin}/events/${encodeURIComponent(input.eventSlug)}`;
  const privacyUrl = `${origin}/privacy`;
  const contactEmail = "igymyouth@gmail.com";
  const deliveryEmail = (input.senderAddress || "geohive@i-gymyouth.org").trim() || "geohive@i-gymyouth.org";
  const bodyHtml = formatSimpleMarkdown(input.messageMd);

  const text = [
    `Hi ${input.recipientName},`,
    "",
    input.messageMd,
    "",
    `Event: ${input.eventTitle}`,
    `When: ${input.when}`,
    `Where: ${input.locationText}`,
    `Ticket Code: ${input.ticketCode}`,
    `Event Details: ${eventUrl}`,
    `Manage / Cancel Registration & Opt Out of Updates: ${input.passUrl}`,
    "",
    "—",
    "International Geoscience Youth Movement (I-GYM) · Supported by IGEO",
    `Event Delivery: ${deliveryEmail} · Organizational & Privacy Inquiries: ${contactEmail}`,
    `Privacy Policy: ${privacyUrl}`,
  ].join("\n");

  const html = `
    <div style="font-family: Figtree, Arial, sans-serif; color: #2B1D12; max-width: 580px; margin: 0 auto; padding: 24px; background: #FFFBF3; border: 1px solid #D8BE9C;">
      <p style="font-family: monospace; font-size: 12px; letter-spacing: 0.1em; color: #B04E17; text-transform: uppercase;">I-GYM GeoHive · Event Update</p>
      <h2 style="margin: 8px 0 12px;">${escapeHtml(input.eventTitle)}</h2>
      <p>Hi ${escapeHtml(input.recipientName)},</p>
      <div>${bodyHtml}</div>
      <hr style="border: 0; border-top: 1px solid #D8BE9C; margin: 18px 0;" />
      <p style="font-size: 13px; color: #5F4A38;">
        <strong>When:</strong> ${escapeHtml(input.when)}<br/>
        <strong>Where:</strong> ${escapeHtml(input.locationText)}<br/>
        <strong>Ticket:</strong> <code>${escapeHtml(input.ticketCode)}</code> ·
        <a href="${escapeHtml(eventUrl)}" style="color: #B04E17;">Event Page</a> ·
        <a href="${escapeHtml(input.passUrl)}" style="color: #B04E17;">Manage Pass / Opt Out</a>
      </p>
      <hr style="border: 0; border-top: 1px solid #E9D9C2; margin: 16px 0;" />
      <p style="font-size: 12px; line-height: 1.5; color: #5F4A38; margin: 0;">
        <strong>International Geoscience Youth Movement (I-GYM)</strong> · Supported by IGEO<br/>
        Do not want further updates for this event?
        <a href="${escapeHtml(input.passUrl)}" style="color: #B04E17;">Cancel your registration &amp; opt out here</a>.<br/>
        Questions or privacy requests: <a href="mailto:${escapeHtml(contactEmail)}" style="color: #B04E17;">${escapeHtml(contactEmail)}</a> ·
        Delivery: <a href="mailto:${escapeHtml(deliveryEmail)}" style="color: #B04E17;">${escapeHtml(deliveryEmail)}</a> ·
        <a href="${escapeHtml(privacyUrl)}" style="color: #B04E17;">Privacy Policy</a>
      </p>
    </div>
  `.trim();

  return {
    subject: `${input.eventTitle} — ${input.subject}`,
    text,
    html,
  };
}
