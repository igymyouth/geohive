import { FIREBASE_WEB_API_KEY } from "./firebase-config";

/**
 * Server-side Firebase Auth account setup for member onboarding, via the
 * Identity Toolkit REST API with the public web API key. This is NOT the
 * Admin SDK (the configured FIREBASE_SERVICE_ACCOUNT belongs to the igymweb
 * project and cannot administer igym-geohive), so accounts are created
 * unverified and the person completes Firebase's own password-reset and
 * verification emails — no password is ever generated for delivery, stored,
 * or logged. The sign-up call needs a throwaway password; it is generated
 * per call, sent only to Google over HTTPS, and discarded.
 *
 * The base URL is overridable (FIREBASE_AUTH_REST_BASE_URL binding) so tests
 * can point it at an unreachable local address instead of touching the live
 * igym-geohive project.
 */

export type AuthUserCreateResult =
  | { status: "created"; uid: string }
  | { status: "exists" }
  | { status: "error"; error: string };

function restBaseUrl(env: { FIREBASE_AUTH_REST_BASE_URL?: string }): string {
  return (env.FIREBASE_AUTH_REST_BASE_URL || "https://identitytoolkit.googleapis.com").replace(/\/+$/, "");
}

async function postJson(
  env: { FIREBASE_AUTH_REST_BASE_URL?: string },
  path: string,
  body: Record<string, unknown>,
): Promise<{ ok: boolean; status: number; json: Record<string, unknown> }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch(`${restBaseUrl(env)}${path}?key=${FIREBASE_WEB_API_KEY}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { ok: res.ok, status: res.status, json };
  } finally {
    clearTimeout(timer);
  }
}

function restErrorMessage(json: Record<string, unknown>): string {
  const err = json.error as { message?: unknown } | undefined;
  return err && typeof err.message === "string" ? err.message : "Unknown Firebase Auth error";
}

function throwawayPassword(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!#%";
  const bytes = new Uint8Array(28);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

/** Create an email/password Firebase user (unverified), or report it exists. */
export async function createAuthUserByEmail(
  env: { FIREBASE_AUTH_REST_BASE_URL?: string },
  email: string,
  displayName: string,
): Promise<AuthUserCreateResult> {
  try {
    const res = await postJson(env, "/v1/accounts:signUp", {
      email,
      password: throwawayPassword(),
      displayName: displayName.slice(0, 120),
      returnSecureToken: true,
    });
    if (res.ok) {
      const uid = typeof res.json.localId === "string" ? res.json.localId : "";
      return uid ? { status: "created", uid } : { status: "error", error: "Firebase sign-up returned no user id." };
    }
    const message = restErrorMessage(res.json);
    if (message.startsWith("EMAIL_EXISTS")) return { status: "exists" };
    if (message.startsWith("OPERATION_NOT_ALLOWED")) {
      return { status: "error", error: "Email/password sign-in is not enabled in Firebase Auth (igym-geohive)." };
    }
    return { status: "error", error: `Firebase sign-up failed: ${message.slice(0, 160)}` };
  } catch (err) {
    return {
      status: "error",
      error: `Firebase sign-up unreachable: ${err instanceof Error ? err.message.slice(0, 120) : "network error"}`,
    };
  }
}

export type AuthOobRequestType = "PASSWORD_RESET" | "VERIFY_EMAIL";

/** Ask Firebase to email a password-reset or address-verification link. */
export async function sendAuthOobCode(
  env: { FIREBASE_AUTH_REST_BASE_URL?: string },
  email: string,
  requestType: AuthOobRequestType,
): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await postJson(env, "/v1/accounts:sendOobCode", { requestType, email });
    if (res.ok) return { ok: true };
    return { ok: false, error: `Firebase ${requestType} email failed: ${restErrorMessage(res.json).slice(0, 160)}` };
  } catch (err) {
    return {
      ok: false,
      error: `Firebase ${requestType} email unreachable: ${err instanceof Error ? err.message.slice(0, 120) : "network error"}`,
    };
  }
}
