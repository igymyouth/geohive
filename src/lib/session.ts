import type { DbUser, GeoHiveEnv, RbacRoleRecord, SessionUser } from "./types";
import { verifyFirebaseIdToken } from "./firebase-jwt";
import { signPayload, verifySignedPayload } from "./tickets";
import { parseFeatureOverrides } from "./rbac";

/** A verified sign-in whose email is not on the roster. The sign-in route
 * tells only this person (who has proven they own the email) that they can
 * request access; it never reveals anything about other addresses. */
export class NotOnRosterError extends Error {
  constructor() {
    super("Your email is not on the GeoHive member roster yet.");
    this.name = "NotOnRosterError";
  }
}

export const SESSION_COOKIE_NAME = "geohive_session";
const SESSION_TTL_SECONDS = 60 * 60 * 12; // 12 hours

interface SessionCookieClaims {
  uid: string;
  email: string;
  exp: number;
  jti?: string;
}

async function hydrateSessionUser(db: D1Database, row: DbUser): Promise<SessionUser> {
  const roleRow = await db
    .prepare("SELECT slug, name, base_role, capabilities_json FROM rbac_roles WHERE slug = ?1 LIMIT 1")
    .bind(row.role)
    .first<Pick<RbacRoleRecord, "slug" | "name" | "base_role" | "capabilities_json">>()
    .catch(() => null);

  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    role: row.role,
    ...(roleRow
      ? {
          baseRole: roleRow.base_role,
          roleName: roleRow.name,
          roleCapabilities: parseFeatureOverrides(roleRow.capabilities_json),
        }
      : {}),
    chapterCode: row.chapter_code,
    status: row.status,
    featureOverrides: parseFeatureOverrides(row.feature_overrides_json),
  };
}

function parseCookies(cookieHeader: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Revoke the session cookie presented on this request (logout): stores the
 * SHA-256 hash of the raw cookie value so the still-unexpired token is
 * rejected by getSessionUser. Best-effort: failures never block logout.
 */
export async function revokeSessionCookie(env: GeoHiveEnv, request: Request): Promise<void> {
  try {
    const raw = parseCookies(request.headers.get("cookie"))[SESSION_COOKIE_NAME];
    if (!raw) return;
    // Verify before inserting: only a genuinely valid, unexpired session
    // token may create a revocation row (no unauthenticated write flood).
    const secret = env.TICKET_SIGNING_SECRET?.trim();
    if (!secret) return;
    const claims = await verifySignedPayload<SessionCookieClaims>(raw, secret);
    if (!claims || typeof claims.exp !== "number" || claims.exp < Math.floor(Date.now() / 1000)) return;
    const tokenHash = await sha256Hex(raw);
    const nowIso = new Date().toISOString();
    const expiresAt = new Date(claims.exp * 1000).toISOString();
    await env.DB.prepare(
      "INSERT OR IGNORE INTO session_revocations (token_hash, expires_at) VALUES (?1, ?2)",
    )
      .bind(tokenHash, expiresAt)
      .run();
    await env.DB.prepare("DELETE FROM session_revocations WHERE expires_at <= ?1")
      .bind(nowIso)
      .run();
  } catch {
    // Revocation is best-effort; cookie clearing still proceeds.
  }
}

async function isSessionRevoked(env: GeoHiveEnv, rawCookie: string): Promise<boolean> {
  try {
    const tokenHash = await sha256Hex(rawCookie);
    const row = await env.DB.prepare(
      "SELECT token_hash FROM session_revocations WHERE token_hash = ?1 AND expires_at > ?2",
    )
      .bind(tokenHash, new Date().toISOString())
      .first<{ token_hash: string }>();
    return !!row;
  } catch {
    return false;
  }
}

/** Secure cookies everywhere (https always; http only on localhost dev
 * hosts, where browsers treat the origin as trustworthy). */
export function isSecureRequestUrl(url: URL): boolean {
  if (url.protocol === "https:") return true;
  const host = url.hostname.toLowerCase().replace(/^\[/, "").replace(/\]$/, "");
  return host === "localhost" || host === "127.0.0.1" || host === "::1";
}

function isBootstrapAdmin(env: Partial<GeoHiveEnv>, email: string): boolean {
  const raw = env.BOOTSTRAP_ADMIN_EMAILS || "";
  const list = raw
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return list.includes(email.toLowerCase());
}

export async function authenticateWithFirebaseToken(
  env: GeoHiveEnv,
  idToken: string,
): Promise<{ user: SessionUser; cookieValue: string }> {
  const claims = await verifyFirebaseIdToken(idToken, env.FIREBASE_AUTH_PROJECT_ID || "igym-geohive");
  if (!claims.emailVerified) {
    throw new Error("Email address must be verified before signing in.");
  }

  let existing = await env.DB.prepare("SELECT * FROM users WHERE email = ?1")
    .bind(claims.email)
    .first<DbUser>();

  if (!existing && isBootstrapAdmin(env, claims.email)) {
    const id = `usr_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    const providers = JSON.stringify([claims.signInProvider]);
    await env.DB.prepare(
      `INSERT INTO users (id, email, display_name, role, chapter_code, status, firebase_uid, auth_providers)
       VALUES (?1, ?2, ?3, 'core_admin', NULL, 'active', ?4, ?5)`,
    )
      .bind(id, claims.email, claims.name, claims.uid, providers)
      .run();

    existing = await env.DB.prepare("SELECT * FROM users WHERE id = ?1").bind(id).first<DbUser>();
  }

  if (!existing) {
    throw new NotOnRosterError();
  }

  if (existing.status === "suspended") {
    throw new Error("Your GeoHive account is suspended.");
  }

  // UID pin (same rule as the Bearer path): once bound, a different Firebase
  // UID for this roster email must not authenticate or silently rebind.
  if (existing.firebase_uid && existing.firebase_uid !== claims.uid) {
    throw new Error("Your sign-in identity does not match the account on file.");
  }

  // Bind firebase_uid and activate invited accounts on first verified login
  const providers = (() => {
    try {
      const parsed = JSON.parse(existing.auth_providers || "[]");
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  })();
  if (!providers.includes(claims.signInProvider)) {
    providers.push(claims.signInProvider);
  }

  if (existing.status === "invited" || existing.firebase_uid !== claims.uid) {
    await env.DB.prepare(
      `UPDATE users
       SET status = 'active',
           firebase_uid = ?1,
           display_name = COALESCE(NULLIF(display_name, ''), ?2),
           auth_providers = ?3,
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE id = ?4 AND (firebase_uid IS NULL OR firebase_uid = ?1)`,
    )
      .bind(claims.uid, claims.name, JSON.stringify(providers), existing.id)
      .run();
    existing = await env.DB.prepare("SELECT * FROM users WHERE id = ?1")
      .bind(existing.id)
      .first<DbUser>();
  }

  if (!existing) {
    throw new Error("Unable to load user profile after login.");
  }
  // Re-assert the pin after the conditional bind: if a concurrent first
  // login with a different UID won the race, this login must not proceed.
  if (existing.firebase_uid && existing.firebase_uid !== claims.uid) {
    throw new Error("Your sign-in identity does not match the account on file.");
  }

  const secret = env.TICKET_SIGNING_SECRET?.trim();
  if (!secret) {
    throw new Error("TICKET_SIGNING_SECRET is not configured on the server.");
  }

  const cookieValue = await signPayload<SessionCookieClaims>(
    {
      uid: existing.id,
      email: existing.email,
      exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
      // Unique per login so logout->re-login (even within the same second)
      // never reissues an identical, already-revoked token.
      jti: crypto.randomUUID(),
    },
    secret,
  );

  return { user: await hydrateSessionUser(env.DB, existing), cookieValue };
}

export async function getSessionUser(request: Request, env: GeoHiveEnv): Promise<SessionUser | null> {
  // 1. Bearer Firebase ID Token (useful for API clients)
  const authHeader = request.headers.get("authorization");
  if (authHeader?.startsWith("Bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token) {
      try {
        const claims = await verifyFirebaseIdToken(token, env.FIREBASE_AUTH_PROJECT_ID || "igym-geohive");
        if (!claims.emailVerified) return null;
        const row = await env.DB.prepare("SELECT * FROM users WHERE email = ?1 AND status = 'active'")
          .bind(claims.email)
          .first<DbUser>();
        // Bind bearer tokens to the Firebase UID on file: once a user has
        // completed a session sign-in (which binds firebase_uid), a token
        // for a different UID on the same email must not authenticate.
        if (row?.firebase_uid && row.firebase_uid !== claims.uid) return null;
        if (row && !row.firebase_uid) {
          // First verified bearer use binds the UID (race-safe conditional
          // update) so later tokens for other UIDs on this email are bound.
          await env.DB.prepare(
            "UPDATE users SET firebase_uid = ?1 WHERE id = ?2 AND firebase_uid IS NULL",
          )
            .bind(claims.uid, row.id)
            .run()
            .catch(() => null);
        }
        return row ? await hydrateSessionUser(env.DB, row) : null;
      } catch {
        return null;
      }
    }
  }

  // 2. Signed HttpOnly session cookie
  const secret = env.TICKET_SIGNING_SECRET?.trim();
  if (!secret) return null;

  const cookies = parseCookies(request.headers.get("cookie"));
  const rawCookie = cookies[SESSION_COOKIE_NAME];
  if (!rawCookie) return null;

  const claims = await verifySignedPayload<SessionCookieClaims>(rawCookie, secret);
  if (!claims || claims.exp < Math.floor(Date.now() / 1000)) return null;
  if (await isSessionRevoked(env, rawCookie)) return null;

  const row = await env.DB.prepare("SELECT * FROM users WHERE id = ?1 AND status = 'active'")
    .bind(claims.uid)
    .first<DbUser>();
  return row ? await hydrateSessionUser(env.DB, row) : null;
}

export function buildSessionCookieHeader(cookieValue: string, isSecure: boolean): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(cookieValue)}`,
    "Path=/",
    `Max-Age=${SESSION_TTL_SECONDS}`,
    "HttpOnly",
    "SameSite=Lax",
  ];
  if (isSecure) parts.push("Secure");
  return parts.join("; ");
}

export function buildClearSessionCookieHeader(isSecure: boolean): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    "Path=/",
    "Max-Age=0",
    "HttpOnly",
    "SameSite=Lax",
  ];
  if (isSecure) parts.push("Secure");
  return parts.join("; ");
}
