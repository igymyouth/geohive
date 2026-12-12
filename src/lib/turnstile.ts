import type { GeoHiveEnv } from "./types";

const TURNSTILE_TEST_KEY_PREFIX = "1x000000000000000000";

export async function verifyTurnstileToken(
  env: Partial<GeoHiveEnv>,
  token: string | null | undefined,
  remoteIp?: string | null,
  productionHost?: string | null,
): Promise<{ ok: boolean; error?: string }> {
  const secret = env.TURNSTILE_SECRET_KEY?.trim();
  // Cloudflare always-pass test keys must never reach production: copied
  // verbatim from .dev.vars.example they would silently disable bot checks.
  // Production detection uses the ENVIRONMENT secret (set only in prod via
  // secrets:push). Hostname checks are unreliable here: custom-domain
  // routing rewrites local test/dev hosts to the production hostname.
  const isProduction = env.ENVIRONMENT?.trim() === "production";
  if (
    isProduction &&
    (secret?.startsWith(TURNSTILE_TEST_KEY_PREFIX) ||
      env.PUBLIC_TURNSTILE_SITE_KEY?.trim().startsWith(TURNSTILE_TEST_KEY_PREFIX))
  ) {
    return { ok: false, error: "Human verification is not configured correctly." };
  }
  if (!secret) {
    // Fail closed: without a configured secret key we cannot verify any
    // token, whether or not a site key is present.
    return { ok: false, error: "Human verification is unavailable. Please try again later." };
  }

  if (!token || !token.trim()) {
    return { ok: false, error: "Please complete the human verification check." };
  }

  const body = new URLSearchParams({
    secret,
    response: token.trim(),
  });
  if (remoteIp) body.set("remoteip", remoteIp);

  const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    body,
  });

  if (!res.ok) {
    return { ok: false, error: `Verification service unavailable (${res.status})` };
  }

  const data = (await res.json()) as { success?: boolean; "error-codes"?: string[] };
  if (!data.success) {
    const code = data["error-codes"]?.join(", ") || "invalid-input-response";
    return { ok: false, error: `Verification failed (${code})` };
  }

  return { ok: true };
}
