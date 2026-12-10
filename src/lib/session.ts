import type { DbUser, GeoHiveEnv, RbacRoleRecord, SessionUser } from "./types";
import { verifyFirebaseIdToken } from "./firebase-jwt";
import { signPayload, verifySignedPayload } from "./tickets";
import { parseFeatureOverrides } from "./rbac";

export const SESSION_COOKIE_NAME = "geohive_session";
const SESSION_TTL_SECONDS = 60 * 60 * 12; // 12 hours

interface SessionCookieClaims {
  uid: string;
  email: string;
  exp: number;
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
    throw new Error(
      "Your email is not on the GeoHive member roster yet. Ask a Core Admin to invite your address.",
    );
  }

  if (existing.status === "suspended") {
    throw new Error("Your GeoHive account is suspended.");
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
       WHERE id = ?4`,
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

  const secret = env.TICKET_SIGNING_SECRET?.trim();
  if (!secret) {
    throw new Error("TICKET_SIGNING_SECRET is not configured on the server.");
  }

  const cookieValue = await signPayload<SessionCookieClaims>(
    {
      uid: existing.id,
      email: existing.email,
      exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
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
