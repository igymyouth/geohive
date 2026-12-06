const encoder = new TextEncoder();
const decoder = new TextDecoder();

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToBytes(str: string): Uint8Array {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (str.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  if (!secret || secret.length < 16) {
    throw new Error("TICKET_SIGNING_SECRET must be at least 16 characters");
  }
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

export async function signPayload<T extends object>(payload: T, secret: string): Promise<string> {
  const key = await importHmacKey(secret);
  const body = bytesToBase64Url(encoder.encode(JSON.stringify(payload)));
  const sigBuffer = await crypto.subtle.sign("HMAC", key, encoder.encode(body));
  const sig = bytesToBase64Url(new Uint8Array(sigBuffer));
  return `${body}.${sig}`;
}

export async function verifySignedPayload<T extends object>(token: string, secret: string): Promise<T | null> {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig) return null;

  try {
    const key = await importHmacKey(secret);
    const sigBytes = base64UrlToBytes(sig);
    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      sigBytes as BufferSource,
      encoder.encode(body),
    );
    if (!valid) return null;
    const json = decoder.decode(base64UrlToBytes(body));
    return JSON.parse(json) as T;
  } catch {
    return null;
  }
}

export interface EventTicketClaims {
  regId: string;
  eventId: string;
  ticketCode: string;
  exp: number;
}

export async function createTicketToken(
  claims: Omit<EventTicketClaims, "exp">,
  secret: string,
  ttlSeconds = 60 * 60 * 24 * 180,
): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  return signPayload<EventTicketClaims>({ ...claims, exp }, secret);
}

export async function verifyTicketToken(token: string, secret: string): Promise<EventTicketClaims | null> {
  const claims = await verifySignedPayload<EventTicketClaims>(token, secret);
  if (!claims || typeof claims.exp !== "number") return null;
  if (claims.exp < Math.floor(Date.now() / 1000)) return null;
  if (!claims.regId || !claims.eventId || !claims.ticketCode) return null;
  return claims;
}
