import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { getSessionUser } from "../../../lib/session";
import { isCoreAdmin } from "../../../lib/rbac";
import { verifyRunnerSecret } from "../../../lib/github";
import {
  ALL_EMAIL_PROVIDERS,
  sendProviderKeepalives,
  type EmailProviderName,
} from "../../../lib/email";
import { isValidEmail } from "../../../lib/validation";
import { writeAuditLog } from "../../../lib/audit";

export const prerender = false;

export const POST: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const isRunner = await verifyRunnerSecret(request, env);
  const user = isRunner ? null : await getSessionUser(request, env);
  if (!isRunner && !user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (!isRunner && !isCoreAdmin(user)) return Response.json({ error: "Forbidden" }, { status: 403 });

  let rawBody: { providers?: unknown; to?: unknown } = {};
  const rawText = await request.text();
  if (rawText.trim()) {
    try {
      rawBody = JSON.parse(rawText) as { providers?: unknown; to?: unknown };
    } catch {
      return Response.json({ error: "Invalid JSON body" }, { status: 400 });
    }
  }

  let providers: EmailProviderName[] | undefined;
  if (rawBody.providers !== undefined) {
    if (!Array.isArray(rawBody.providers) || rawBody.providers.length === 0) {
      return Response.json({ error: "providers must be a non-empty array" }, { status: 400 });
    }
    const validSet = new Set<string>(ALL_EMAIL_PROVIDERS);
    const cleaned: EmailProviderName[] = [];
    for (const p of rawBody.providers) {
      const norm = String(p).trim().toLowerCase();
      if (!validSet.has(norm)) {
        return Response.json({ error: `Unsupported provider: ${p}` }, { status: 400 });
      }
      if (!cleaned.includes(norm as EmailProviderName)) {
        cleaned.push(norm as EmailProviderName);
      }
    }
    providers = cleaned;
  }

  let to: string | undefined;
  if (rawBody.to !== undefined) {
    const candidate = String(rawBody.to).trim();
    if (!isValidEmail(candidate)) {
      return Response.json({ error: "Invalid recipient email" }, { status: 400 });
    }
    to = candidate;
  }

  const summary = await sendProviderKeepalives(env, { providers, to });
  const ok = summary.configuredCount > 0 && summary.failedCount === 0;

  await writeAuditLog(env, {
    actorId: user?.id ?? null,
    actorEmail: user?.email ?? "cron@geohive",
    action: "email.keepalive",
    targetType: "email_providers",
    targetId: "keepalive",
    metadata: {
      to: summary.to,
      configuredCount: summary.configuredCount,
      succeededCount: summary.succeededCount,
      failedCount: summary.failedCount,
      providers: summary.results.map((r) => ({
        provider: r.provider,
        configured: r.configured,
        ok: r.ok,
      })),
    },
  });

  const status = summary.configuredCount === 0 ? 503 : summary.failedCount > 0 ? 502 : 200;
  return Response.json({ ok, ...summary }, { status });
};
