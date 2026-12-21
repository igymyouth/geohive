import {
  formatEmailSubject,
  sendEmail,
  sendNow,
  type EmailCategory,
  type EmailMode,
  type EmailResult,
} from "./email";
import type { EmailOutboxRecord, GeoHiveEnv, SessionUser } from "./types";
import { escapeHtml } from "./validation";

/**
 * Email Oracle: the approval broker for human-authored mail. Queueing writes
 * the exact message to email_outbox and nothing is sent; a Core Admin later
 * approves it in the Email Oracle panel, at which point dispatchQueuedEmail
 * claims the row and sends via the normal provider chain. Automatic system
 * mail never enters this queue — it sends immediately via sendEmail (which
 * records a sent/failed ledger row for the same global view).
 */

export interface QueueEmailMessage {
  to: string;
  toName?: string;
  subject: string;
  category: EmailCategory;
  html: string;
  text: string;
  replyTo?: string;
  relatedType?: string | null;
  relatedId?: string | null;
}

export interface QueueEmailsResult {
  ids: string[];
  campaignId: string | null;
  count: number;
  /** Whether the "awaiting approval" ping to the ops inbox was delivered. */
  alertOk: boolean;
}

function newOutboxId(): string {
  return `eml_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

async function sendQueueAlert(
  env: GeoHiveEnv,
  origin: string,
  actor: SessionUser,
  mode: EmailMode,
  messages: QueueEmailMessage[],
  campaignId: string | null,
): Promise<boolean> {
  const to = (env.EMAIL_REPLY_TO || "").trim() || "igymyouth@gmail.com";
  const pendingRow = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM email_outbox WHERE status = 'queued'",
  ).first<{ n: number }>();
  const pending = pendingRow?.n ?? messages.length;
  const cleanOrigin = origin.replace(/\/+$/, "");
  const firstSubject = messages[0]
    ? formatEmailSubject(messages[0].category, messages[0].subject)
    : "(no subject)";
  const categoryLabel = messages[0]?.category || mode;

  const result = await sendEmail(
    env,
    {
      to,
      toName: "I-GYM GeoHive Ops",
      category: "transactional",
      subject: `${pending} email(s) awaiting approval in GeoHive`,
      text: [
        `Hi,`,
        "",
        `${messages.length} new email(s) from ${actor.displayName} <${actor.email}> were queued for approval (${categoryLabel}).`,
        `Subject: ${firstSubject}`,
        campaignId ? `Campaign: ${campaignId}` : null,
        `Total queued awaiting approval: ${pending}`,
        "",
        `Approve or reject them in GeoHive (Emails to approve): ${cleanOrigin}/dashboard#emails`,
        "",
        "— I-GYM GeoHive",
      ]
        .filter((line): line is string => line !== null)
        .join("\n"),
      html: `<div style="font-family: Figtree, Arial, sans-serif; color: #2B1D12; max-width: 560px; margin: 0 auto; padding: 24px; background: #FFFBF3; border: 1px solid #D8BE9C;">
        <p style="font-family: monospace; font-size: 12px; letter-spacing: 0.1em; color: #B04E17; text-transform: uppercase;">I-GYM GeoHive · Emails to approve</p>
        <h2 style="margin: 8px 0 12px; font-size: 1.15rem;">${pending} email(s) awaiting approval</h2>
        <p>${messages.length} new email(s) from <strong>${escapeHtml(actor.displayName)}</strong> (${escapeHtml(actor.email)}) were queued (${escapeHtml(categoryLabel)}).</p>
        <p><strong>Subject:</strong> ${escapeHtml(firstSubject)}<br/>
        ${campaignId ? `<strong>Campaign:</strong> <code>${escapeHtml(campaignId)}</code><br/>` : ""}
        <strong>Total queued:</strong> ${pending}</p>
        <p style="margin: 20px 0;">
          <a href="${escapeHtml(cleanOrigin)}/dashboard#emails" style="display: inline-block; padding: 10px 18px; background: #B04E17; color: #fff; text-decoration: none; font-weight: 600;">Open Emails to approve</a>
        </p>
        <p style="font-size: 13px; color: #5F4A38;">Nothing has been sent yet. Core Admins approve or reject queued mail in GeoHive under Emails to approve.</p>
      </div>`,
    },
    "transactional",
    {
      relatedType: "email_campaign",
      relatedId: campaignId,
      requestedById: actor.id,
      requestedByEmail: actor.email,
      requestedByName: actor.displayName,
    },
  );
  return result.ok;
}

/**
 * Queue one submission action (a single message, or a whole broadcast
 * campaign) for approval. Inserts happen before the alert ping; if an insert
 * throws, the caller sees the failure and nothing has been sent. The alert
 * ping is best-effort: its failure never un-queues the mail.
 */
export async function queueEmails(
  env: GeoHiveEnv,
  origin: string,
  actor: SessionUser,
  mode: EmailMode,
  messages: QueueEmailMessage[],
  options: { campaignId?: string | null; notify?: boolean } = {},
): Promise<QueueEmailsResult> {
  if (messages.length === 0) {
    return { ids: [], campaignId: options.campaignId ?? null, count: 0, alertOk: false };
  }
  const campaignId =
    options.campaignId ??
    (messages.length > 1 ? `camp_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}` : null);
  const ids: string[] = [];

  for (const msg of messages) {
    const id = newOutboxId();
    ids.push(id);
    await env.DB.prepare(
      `INSERT INTO email_outbox (
         id, campaign_id, category, mode, to_address, to_name, subject, text_body, html_body,
         reply_to, status, requested_by_id, requested_by_email, requested_by_name,
         related_type, related_id
       ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 'queued', ?11, ?12, ?13, ?14, ?15)`,
    )
      .bind(
        id,
        campaignId,
        msg.category,
        mode,
        msg.to,
        msg.toName ?? null,
        formatEmailSubject(msg.category, msg.subject),
        msg.text,
        msg.html,
        msg.replyTo ?? null,
        actor.id,
        actor.email,
        actor.displayName,
        msg.relatedType ?? null,
        msg.relatedId ?? null,
      )
      .run();
  }

  let alertOk = false;
  if (options.notify !== false) {
    try {
      alertOk = await sendQueueAlert(env, origin, actor, mode, messages, campaignId);
    } catch (err) {
      console.error("queueEmails alert failed:", err);
      alertOk = false;
    }
  }

  return { ids, campaignId, count: ids.length, alertOk };
}

export interface DispatchQueuedResult {
  ok: boolean;
  reason?: "not_found" | "not_queued";
  provider: string | null;
  messageId?: string;
  error?: string;
  email?: EmailOutboxRecord;
}

/**
 * Approve-and-send one queued (or previously failed, i.e. retry) row. The
 * conditional status claim is the concurrency guard: two approvers clicking
 * at once cannot both dispatch the same message.
 */
export async function dispatchQueuedEmail(
  env: GeoHiveEnv,
  approver: SessionUser,
  id: string,
): Promise<DispatchQueuedResult> {
  const row = await env.DB.prepare("SELECT * FROM email_outbox WHERE id = ?1")
    .bind(id)
    .first<EmailOutboxRecord>();
  if (!row) return { ok: false, reason: "not_found", provider: null };

  const claim = await env.DB.prepare(
    `UPDATE email_outbox
     SET status = 'sending', approved_by_id = ?2, approved_by_email = ?3,
         approved_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE id = ?1 AND status IN ('queued', 'failed')`,
  )
    .bind(id, approver.id, approver.email)
    .run();
  if ((claim.meta?.changes ?? 0) === 0) {
    return { ok: false, reason: "not_queued", provider: null, email: row };
  }

  let result: EmailResult;
  try {
    result = await sendNow(
      env,
      {
        to: row.to_address,
        toName: row.to_name ?? undefined,
        category: row.category as EmailCategory,
        subject: row.subject,
        text: row.text_body,
        html: row.html_body,
        replyTo: row.reply_to ?? undefined,
      },
      row.mode === "broadcast" ? "broadcast" : "transactional",
    );
  } catch (err) {
    result = {
      ok: false,
      provider: null,
      attempts: [{ provider: "brevo", ok: false, error: err instanceof Error ? err.message : String(err) }],
    };
  }

  const lastError = result.ok
    ? null
    : (result.attempts.find((a) => a.error)?.error ?? "All email providers failed");

  await env.DB.prepare(
    `UPDATE email_outbox
     SET status = ?2, provider_used = ?3, provider_message_id = ?4, last_error = ?5,
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE id = ?1`,
  )
    .bind(id, result.ok ? "sent" : "failed", result.provider, result.messageId ?? null, lastError?.slice(0, 500) ?? null)
    .run();

  const updated = await env.DB.prepare("SELECT * FROM email_outbox WHERE id = ?1")
    .bind(id)
    .first<EmailOutboxRecord>();
  return {
    ok: result.ok,
    provider: result.provider,
    messageId: result.messageId,
    error: lastError ?? undefined,
    email: updated ?? undefined,
  };
}

export interface RejectQueuedResult {
  ok: boolean;
  reason?: "not_found" | "not_queued";
  email?: EmailOutboxRecord;
}

/** Reject a queued (or failed) row without sending. Records the reviewer in
 * the approved_by columns so the panel can show who actioned the row. */
export async function rejectQueuedEmail(
  env: GeoHiveEnv,
  reviewer: SessionUser,
  id: string,
  reason: string,
): Promise<RejectQueuedResult> {
  const row = await env.DB.prepare("SELECT * FROM email_outbox WHERE id = ?1")
    .bind(id)
    .first<EmailOutboxRecord>();
  if (!row) return { ok: false, reason: "not_found" };

  const claim = await env.DB.prepare(
    `UPDATE email_outbox
     SET status = 'rejected', rejection_reason = ?4, approved_by_id = ?2, approved_by_email = ?3,
         approved_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE id = ?1 AND status IN ('queued', 'failed')`,
  )
    .bind(id, reviewer.id, reviewer.email, reason.slice(0, 300) || null)
    .run();
  if ((claim.meta?.changes ?? 0) === 0) {
    return { ok: false, reason: "not_queued", email: row };
  }

  const updated = await env.DB.prepare("SELECT * FROM email_outbox WHERE id = ?1")
    .bind(id)
    .first<EmailOutboxRecord>();
  return { ok: true, email: updated ?? undefined };
}
