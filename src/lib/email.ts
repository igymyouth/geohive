import type { GeoHiveEnv } from "./types";

export type EmailProviderName = "gmail" | "brevo" | "resend";
export type EmailMode = "transactional" | "broadcast";
export type EmailCategory =
  | "events"
  | "events-broadcast"
  | "applications"
  | "tlm"
  | "transactional"
  | "invites"
  | "keepalive";

export interface EmailMessage {
  to: string;
  toName?: string;
  subject: string;
  category?: EmailCategory;
  html: string;
  text: string;
  replyTo?: string;
}

const CATEGORY_TAGS: Record<EmailCategory, string> = {
  events: "[GeoHive · Events]",
  "events-broadcast": "[GeoHive · Events Broadcast]",
  applications: "[GeoHive · Applications]",
  tlm: "[GeoHive · TLM]",
  transactional: "[GeoHive · Transactional]",
  invites: "[GeoHive · Invites]",
  keepalive: "[GeoHive · Keepalive]",
};

export function formatEmailSubject(category: EmailCategory, subject: string): string {
  const clean = subject.trim();
  const tag = CATEGORY_TAGS[category];
  if (clean.startsWith("[GeoHive")) return clean;
  return `${tag} ${clean}`;
}

export interface EmailAttempt {
  provider: EmailProviderName;
  ok: boolean;
  messageId?: string;
  error?: string;
}

export interface EmailResult {
  ok: boolean;
  provider: EmailProviderName | null;
  messageId?: string;
  attempts: EmailAttempt[];
}

const encoder = new TextEncoder();

function encodeBase64Utf8(input: string): string {
  const bytes = encoder.encode(input);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function encodeBase64UrlUtf8(input: string): string {
  return encodeBase64Utf8(input).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function encodeMimeHeader(value: string): string {
  // Encode non-ASCII header names/subjects safely per RFC 2047
  if (/^[\x20-\x7E]*$/.test(value)) return value;
  return `=?UTF-8?B?${encodeBase64Utf8(value)}?=`;
}

function sanitizeHeader(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

export function buildRawGmailMimeMessage(params: {
  fromName: string;
  fromAddress: string;
  to: string;
  toName?: string;
  replyTo?: string;
  subject: string;
  text: string;
  html: string;
}): string {
  const boundary = `geohive_${crypto.randomUUID().replace(/-/g, "")}`;
  const fromHeader = `${encodeMimeHeader(sanitizeHeader(params.fromName))} <${sanitizeHeader(params.fromAddress)}>`;
  const toHeader = params.toName
    ? `${encodeMimeHeader(sanitizeHeader(params.toName))} <${sanitizeHeader(params.to)}>`
    : sanitizeHeader(params.to);

  const lines = [
    `From: ${fromHeader}`,
    `To: ${toHeader}`,
    ...(params.replyTo ? [`Reply-To: ${sanitizeHeader(params.replyTo)}`] : []),
    `Subject: ${encodeMimeHeader(sanitizeHeader(params.subject))}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    encodeBase64Utf8(params.text),
    "",
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    "Content-Transfer-Encoding: base64",
    "",
    encodeBase64Utf8(params.html),
    "",
    `--${boundary}--`,
  ];

  return encodeBase64UrlUtf8(lines.join("\r\n"));
}

async function sendWithGmailApi(env: Partial<GeoHiveEnv>, msg: EmailMessage): Promise<EmailAttempt> {
  if (!env.GMAIL_CLIENT_ID || !env.GMAIL_CLIENT_SECRET || !env.GMAIL_REFRESH_TOKEN) {
    return { provider: "gmail", ok: false, error: "Gmail OAuth credentials not configured" };
  }

  try {
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: env.GMAIL_CLIENT_ID,
        client_secret: env.GMAIL_CLIENT_SECRET,
        refresh_token: env.GMAIL_REFRESH_TOKEN,
        grant_type: "refresh_token",
      }),
    });

    if (!tokenRes.ok) {
      const errBody = await tokenRes.text();
      return { provider: "gmail", ok: false, error: `OAuth refresh failed (${tokenRes.status}): ${errBody.slice(0, 200)}` };
    }

    const tokenJson = (await tokenRes.json()) as { access_token?: string };
    if (!tokenJson.access_token) {
      return { provider: "gmail", ok: false, error: "OAuth response missing access_token" };
    }

    const senderAddress = env.GMAIL_SENDER_ADDRESS || "igymyouth@gmail.com";
    const raw = buildRawGmailMimeMessage({
      fromName: env.EMAIL_FROM_NAME || "I-GYM GeoHive",
      fromAddress: senderAddress,
      to: msg.to,
      toName: msg.toName,
      replyTo: msg.replyTo || env.EMAIL_REPLY_TO || senderAddress,
      subject: msg.subject,
      text: msg.text,
      html: msg.html,
    });

    const sendRes = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
      method: "POST",
      headers: {
        authorization: `Bearer ${tokenJson.access_token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ raw }),
    });

    if (!sendRes.ok) {
      const errBody = await sendRes.text();
      return { provider: "gmail", ok: false, error: `Gmail API send failed (${sendRes.status}): ${errBody.slice(0, 200)}` };
    }

    const payload = (await sendRes.json()) as { id?: string };
    return { provider: "gmail", ok: true, messageId: payload.id };
  } catch (err) {
    return { provider: "gmail", ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

async function sendWithBrevo(env: Partial<GeoHiveEnv>, msg: EmailMessage): Promise<EmailAttempt> {
  if (!env.BREVO_API_KEY) {
    return { provider: "brevo", ok: false, error: "BREVO_API_KEY not configured" };
  }

  try {
    const fromEmail = env.EMAIL_FROM_ADDRESS || "geohive@i-gymyouth.org";
    const fromName = env.EMAIL_FROM_NAME || "I-GYM GeoHive";
    const replyTo = msg.replyTo || env.EMAIL_REPLY_TO || "igymyouth@gmail.com";

    const res = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        "api-key": env.BREVO_API_KEY,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify({
        sender: { name: fromName, email: fromEmail },
        to: [{ email: msg.to, ...(msg.toName ? { name: msg.toName } : {}) }],
        replyTo: { email: replyTo },
        subject: msg.subject,
        htmlContent: msg.html,
        textContent: msg.text,
      }),
    });

    if (!res.ok) {
      const errBody = await res.text();
      return { provider: "brevo", ok: false, error: `Brevo failed (${res.status}): ${errBody.slice(0, 200)}` };
    }

    const payload = (await res.json()) as { messageId?: string };
    return { provider: "brevo", ok: true, messageId: payload.messageId };
  } catch (err) {
    return { provider: "brevo", ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

async function sendWithResend(env: Partial<GeoHiveEnv>, msg: EmailMessage): Promise<EmailAttempt> {
  if (!env.RESEND_API_KEY) {
    return { provider: "resend", ok: false, error: "RESEND_API_KEY not configured" };
  }

  try {
    const fromEmail = env.EMAIL_FROM_ADDRESS || "geohive@i-gymyouth.org";
    const fromName = env.EMAIL_FROM_NAME || "I-GYM GeoHive";
    const replyTo = msg.replyTo || env.EMAIL_REPLY_TO || "igymyouth@gmail.com";

    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        authorization: `Bearer ${env.RESEND_API_KEY}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        from: `${fromName} <${fromEmail}>`,
        to: [msg.to],
        reply_to: replyTo,
        subject: msg.subject,
        html: msg.html,
        text: msg.text,
      }),
    });

    if (!res.ok) {
      const errBody = await res.text();
      return { provider: "resend", ok: false, error: `Resend failed (${res.status}): ${errBody.slice(0, 200)}` };
    }

    const payload = (await res.json()) as { id?: string };
    return { provider: "resend", ok: true, messageId: payload.id };
  } catch (err) {
    return { provider: "resend", ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export function resolveProviderOrder(
  configured: string | undefined,
  mode: EmailMode,
): EmailProviderName[] {
  const norm = (configured || "auto").trim().toLowerCase();
  let order: EmailProviderName[];
  if (norm === "gmail") order = ["gmail", "brevo", "resend"];
  else if (norm === "brevo") order = ["brevo", "resend", "gmail"];
  else if (norm === "resend") order = ["resend", "brevo", "gmail"];
  // auto mode: high-trust Gmail API first for 1:1 transactional, Brevo/Resend first for bulk broadcasts
  else order = mode === "broadcast" ? ["brevo", "resend"] : ["gmail", "brevo", "resend"];
  // Broadcasts must never fall back to the shared Gmail inbox, even when
  // EMAIL_PROVIDER is explicitly configured to prefer it.
  if (mode === "broadcast") {
    order = order.filter((provider) => provider !== "gmail");
    if (order.length === 0) order = ["brevo", "resend"];
  }
  return order;
}

export const ALL_EMAIL_PROVIDERS: readonly EmailProviderName[] = ["gmail", "brevo", "resend"];

export function isProviderConfigured(env: Partial<GeoHiveEnv>, provider: EmailProviderName): boolean {
  if (provider === "gmail") {
    return Boolean(env.GMAIL_CLIENT_ID && env.GMAIL_CLIENT_SECRET && env.GMAIL_REFRESH_TOKEN);
  }
  if (provider === "brevo") {
    return Boolean(env.BREVO_API_KEY);
  }
  return Boolean(env.RESEND_API_KEY);
}

export interface ProviderKeepaliveResult {
  provider: EmailProviderName;
  configured: boolean;
  ok: boolean;
  skipped?: boolean;
  messageId?: string;
  error?: string;
}

export interface KeepaliveSummary {
  to: string;
  results: ProviderKeepaliveResult[];
  configuredCount: number;
  succeededCount: number;
  failedCount: number;
}

async function sendViaProvider(
  provider: EmailProviderName,
  env: Partial<GeoHiveEnv>,
  msg: EmailMessage,
): Promise<EmailAttempt> {
  if (provider === "gmail") return sendWithGmailApi(env, msg);
  if (provider === "brevo") return sendWithBrevo(env, msg);
  return sendWithResend(env, msg);
}

export interface SendEmailOptions {
  /** Record this automatic send in the Email Oracle outbox (default true when a DB is bound). */
  record?: boolean;
  requestedById?: string | null;
  requestedByEmail?: string | null;
  requestedByName?: string | null;
  campaignId?: string | null;
  relatedType?: string | null;
  relatedId?: string | null;
}

interface OutboxRecordInput extends SendEmailOptions {
  category: EmailCategory;
  mode: EmailMode;
  msg: EmailMessage;
  status: "sent" | "failed";
  providerUsed: string | null;
  providerMessageId?: string | null;
  lastError?: string | null;
}

/**
 * Best-effort Email Oracle ledger row for an automatic send. Recording must
 * never break the send path itself (same posture as writeAuditLog), and it
 * no-ops when no DB is bound (unit tests call these helpers with plain envs).
 */
async function recordEmailOutbox(
  env: Partial<GeoHiveEnv>,
  input: OutboxRecordInput,
): Promise<void> {
  if (!env.DB || input.record === false) return;
  try {
    const id = `eml_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    await env.DB.prepare(
      `INSERT INTO email_outbox (
         id, campaign_id, category, mode, to_address, to_name, subject, text_body, html_body,
         reply_to, status, requested_by_id, requested_by_email, requested_by_name,
         provider_used, provider_message_id, last_error, related_type, related_id
       ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19)`,
    )
      .bind(
        id,
        input.campaignId ?? null,
        input.category,
        input.mode,
        input.msg.to,
        input.msg.toName ?? null,
        input.msg.subject,
        input.msg.text,
        input.msg.html,
        input.msg.replyTo ?? null,
        input.status,
        input.requestedById ?? null,
        input.requestedByEmail ?? null,
        input.requestedByName ?? null,
        input.providerUsed,
        input.providerMessageId ?? null,
        input.lastError?.slice(0, 500) ?? null,
        input.relatedType ?? null,
        input.relatedId ?? null,
      )
      .run();
  } catch (err) {
    console.error("recordEmailOutbox failed:", err);
  }
}

export async function sendProviderKeepalives(
  env: Partial<GeoHiveEnv>,
  options?: { to?: string; providers?: EmailProviderName[] },
): Promise<KeepaliveSummary> {
  const to = (options?.to || env.EMAIL_REPLY_TO || "igymyouth@gmail.com").trim();
  const providers = options?.providers?.length ? options.providers : [...ALL_EMAIL_PROVIDERS];
  const timestamp = new Date().toISOString();
  const dateTag = timestamp.slice(0, 10);
  const results: ProviderKeepaliveResult[] = [];

  for (const provider of providers) {
    if (!isProviderConfigured(env, provider)) {
      results.push({ provider, configured: false, ok: false, skipped: true });
      continue;
    }

    const label = provider.toUpperCase();
    const msg: EmailMessage = {
      to,
      category: "keepalive",
      subject: formatEmailSubject("keepalive", `${label} credential & sender heartbeat (${dateTag})`),
      text: [
        `GeoHive scheduled email provider keepalive`,
        `Provider: ${label}`,
        `Sender: ${env.EMAIL_FROM_ADDRESS || "geohive@i-gymyouth.org"}`,
        `Timestamp (UTC): ${timestamp}`,
        ``,
        `This ping keeps API keys/OAuth tokens active (e.g., Brevo 90-day idle window) and verifies delivery.`,
      ].join("\n"),
      html: `<div style="font-family: Figtree, Arial, sans-serif; color: #2B1D12; max-width: 560px; padding: 18px; background: #FFFBF3; border: 1px solid #D8BE9C;">
        <h3 style="margin-top: 0;">GeoHive Provider Keepalive (${label})</h3>
        <p><strong>Provider:</strong> ${label}<br><strong>From:</strong> ${env.EMAIL_FROM_ADDRESS || "geohive@i-gymyouth.org"}<br><strong>Timestamp (UTC):</strong> ${timestamp}</p>
        <p style="font-size: 13px; color: #5C4432;">Automated heartbeat to prevent idle credential expiry and verify delivery.</p>
      </div>`,
    };

    const attempt = await sendViaProvider(provider, env, msg);
    await recordEmailOutbox(env, {
      category: "keepalive",
      mode: "transactional",
      msg,
      status: attempt.ok ? "sent" : "failed",
      providerUsed: attempt.provider,
      providerMessageId: attempt.messageId ?? null,
      lastError: attempt.error ?? null,
    });
    results.push({
      provider,
      configured: true,
      ok: attempt.ok,
      ...(attempt.messageId ? { messageId: attempt.messageId } : {}),
      ...(attempt.error ? { error: attempt.error } : {}),
    });
  }

  const configuredCount = results.filter((r) => r.configured).length;
  const succeededCount = results.filter((r) => r.ok).length;
  const failedCount = results.filter((r) => r.configured && !r.ok).length;

  return {
    to,
    results,
    configuredCount,
    succeededCount,
    failedCount,
  };
}

/**
 * Dispatch a message through the provider chain immediately, with no outbox
 * recording. This is the primitive the Email Oracle uses to send a queued
 * row after Core Admin approval — the queued row itself is the ledger, so
 * recording here would double-count it.
 */
export async function sendNow(
  env: Partial<GeoHiveEnv>,
  msg: EmailMessage,
  mode: EmailMode = "transactional",
): Promise<EmailResult> {
  const category: EmailCategory =
    msg.category || (mode === "broadcast" ? "events-broadcast" : "transactional");
  const normalizedMsg: EmailMessage = {
    ...msg,
    subject: formatEmailSubject(category, msg.subject),
  };

  const order = resolveProviderOrder(env.EMAIL_PROVIDER, mode);
  const attempts: EmailAttempt[] = [];

  for (const provider of order) {
    const attempt = await sendViaProvider(provider, env, normalizedMsg);

    attempts.push(attempt);
    if (attempt.ok) {
      return {
        ok: true,
        provider,
        messageId: attempt.messageId,
        attempts,
      };
    }
  }

  return {
    ok: false,
    provider: null,
    attempts,
  };
}

/**
 * Automatic (system) send path: dispatch now and record the outcome in the
 * Email Oracle outbox so Core Admins see every category in one global view.
 * Human-authored mail must NOT use this — it goes through queueEmails in
 * email-outbox.ts and is only dispatched (via sendNow) after approval.
 */
export async function sendEmail(
  env: Partial<GeoHiveEnv>,
  msg: EmailMessage,
  mode: EmailMode = "transactional",
  options: SendEmailOptions = {},
): Promise<EmailResult> {
  const category: EmailCategory =
    msg.category || (mode === "broadcast" ? "events-broadcast" : "transactional");
  const normalizedMsg: EmailMessage = {
    ...msg,
    subject: formatEmailSubject(category, msg.subject),
  };

  const result = await sendNow(env, normalizedMsg, mode);
  await recordEmailOutbox(env, {
    ...options,
    category,
    mode,
    msg: normalizedMsg,
    status: result.ok ? "sent" : "failed",
    providerUsed: result.provider,
    providerMessageId: result.messageId ?? null,
    lastError: result.ok
      ? null
      : (result.attempts.find((a) => a.error)?.error ?? "All email providers failed"),
  });
  return result;
}
