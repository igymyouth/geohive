const FIREBASE_PROJECT_ID = "igym-geohive";
const FIREBASE_JWK_URL =
  "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";

export interface VerifiedFirebaseClaims {
  uid: string;
  email: string;
  emailVerified: boolean;
  name: string;
  signInProvider: string;
}

interface GoogleJwk extends JsonWebKey {
  kid: string;
}

let cachedJwks: { keys: GoogleJwk[]; expiresAt: number } | null = null;

function base64UrlToUint8Array(str: string): Uint8Array {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (str.length % 4)) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function decodeJwtPart<T>(part: string): T {
  const bytes = base64UrlToUint8Array(part);
  return JSON.parse(new TextDecoder().decode(bytes)) as T;
}

async function fetchGoogleJwks(forceRefresh = false): Promise<GoogleJwk[]> {
  const now = Date.now();
  if (!forceRefresh && cachedJwks && cachedJwks.expiresAt > now) {
    return cachedJwks.keys;
  }

  const res = await fetch(FIREBASE_JWK_URL);
  if (!res.ok) {
    throw new Error(`Failed to load Firebase JWKs (${res.status})`);
  }

  const cacheControl = res.headers.get("cache-control") || "";
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSeconds = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
  const payload = (await res.json()) as { keys?: GoogleJwk[] };
  if (!Array.isArray(payload.keys)) {
    throw new Error("Invalid Firebase JWK payload");
  }

  cachedJwks = {
    keys: payload.keys,
    expiresAt: now + Math.max(60, maxAgeSeconds) * 1000,
  };
  return payload.keys;
}

export async function verifyFirebaseIdToken(
  idToken: string,
  projectId = FIREBASE_PROJECT_ID,
  jwkOverride?: GoogleJwk[],
): Promise<VerifiedFirebaseClaims> {
  const parts = idToken.trim().split(".");
  if (parts.length !== 3) {
    throw new Error("Malformed Firebase ID token");
  }

  const [headerPart, payloadPart, sigPart] = parts;
  const header = decodeJwtPart<{ alg?: string; kid?: string }>(headerPart);
  if (header.alg !== "RS256" || !header.kid) {
    throw new Error("Invalid Firebase token header");
  }

  const payload = decodeJwtPart<{
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    auth_time?: number;
    email?: string;
    email_verified?: boolean;
    name?: string;
    firebase?: { sign_in_provider?: string };
  }>(payloadPart);

  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.aud !== projectId) {
    throw new Error("Token audience mismatch");
  }
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error("Token issuer mismatch");
  }
  if (!payload.sub || typeof payload.sub !== "string" || payload.sub.length > 128) {
    throw new Error("Invalid token subject");
  }
  if (typeof payload.exp !== "number" || payload.exp <= nowSec) {
    throw new Error("Firebase token expired");
  }
  if (typeof payload.iat !== "number" || payload.iat > nowSec + 300) {
    throw new Error("Firebase token issued in the future");
  }

  let keys = jwkOverride || (await fetchGoogleJwks(false));
  let jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk && !jwkOverride) {
    keys = await fetchGoogleJwks(true);
    jwk = keys.find((k) => k.kid === header.kid);
  }
  if (!jwk) {
    throw new Error("Signing key not found for Firebase token");
  }

  const cryptoKey = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"],
  );

  const sigBytes = base64UrlToUint8Array(sigPart);
  const signedBytes = new TextEncoder().encode(`${headerPart}.${payloadPart}`);
  const verified = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    cryptoKey,
    sigBytes as BufferSource,
    signedBytes,
  );
  if (!verified) {
    throw new Error("Invalid Firebase token signature");
  }

  const email = (payload.email || "").trim().toLowerCase();
  if (!email) {
    throw new Error("Token does not include an email address");
  }

  return {
    uid: payload.sub,
    email,
    emailVerified: Boolean(payload.email_verified),
    name: (payload.name || email.split("@")[0]).trim(),
    signInProvider: payload.firebase?.sign_in_provider || "unknown",
  };
}
