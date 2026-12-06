import type { GeoHiveEnv } from "./types";

export async function verifyTurnstileToken(
  env: Partial<GeoHiveEnv>,
  token: string | null | undefined,
  remoteIp?: string | null,
): Promise<{ ok: boolean; error?: string }> {
  const secret = env.TURNSTILE_SECRET_KEY?.trim();
  if (!secret) {
    // Allow local dev without Turnstile configured if site key is also absent
    if (!env.PUBLIC_TURNSTILE_SITE_KEY?.trim()) {
      return { ok: true };
    }
    return { ok: false, error: "TURNSTILE_SECRET_KEY is not configured" };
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
