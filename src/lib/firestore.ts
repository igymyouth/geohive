const FIRESTORE_SCOPE = "https://www.googleapis.com/auth/datastore";
const DEFAULT_TOKEN_URI = "https://oauth2.googleapis.com/token";
const encoder = new TextEncoder();

export interface ServiceAccountCredentials {
  project_id: string;
  client_email: string;
  private_key: string;
  token_uri?: string;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const b64 = pem
    .replace(/-----BEGIN PRIVATE KEY-----/g, "")
    .replace(/-----END PRIVATE KEY-----/g, "")
    .replace(/\s+/g, "");
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes.buffer;
}

export function decodeFirestoreValue(value: Record<string, unknown> | undefined): unknown {
  if (!value || typeof value !== "object") return undefined;
  if ("nullValue" in value) return null;
  if ("booleanValue" in value) return Boolean(value.booleanValue);
  if ("integerValue" in value) return Number(value.integerValue);
  if ("doubleValue" in value) return Number(value.doubleValue);
  if ("stringValue" in value) return String(value.stringValue);
  if ("timestampValue" in value) return String(value.timestampValue);
  if ("arrayValue" in value) {
    const arr = value.arrayValue as { values?: Array<Record<string, unknown>> } | undefined;
    const items = Array.isArray(arr?.values) ? arr.values : [];
    return items.map((item) => decodeFirestoreValue(item));
  }
  if ("mapValue" in value) {
    const map = value.mapValue as { fields?: Record<string, Record<string, unknown>> } | undefined;
    return decodeFirestoreFields(map?.fields);
  }
  return undefined;
}

export function decodeFirestoreFields(
  fields: Record<string, Record<string, unknown>> | undefined,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!fields || typeof fields !== "object") return out;
  for (const [key, val] of Object.entries(fields)) {
    out[key] = decodeFirestoreValue(val);
  }
  return out;
}

export function parseServiceAccountJson(raw: string): ServiceAccountCredentials {
  const parsed = JSON.parse(raw.trim()) as Partial<ServiceAccountCredentials>;
  if (!parsed.project_id || !parsed.client_email || !parsed.private_key) {
    throw new Error("Invalid FIREBASE_SERVICE_ACCOUNT JSON");
  }
  return parsed as ServiceAccountCredentials;
}

async function createServiceAccountJwt(sa: ServiceAccountCredentials): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = bytesToBase64Url(encoder.encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
  const claims = bytesToBase64Url(
    encoder.encode(
      JSON.stringify({
        iss: sa.client_email,
        scope: FIRESTORE_SCOPE,
        aud: sa.token_uri || DEFAULT_TOKEN_URI,
        iat: now,
        exp: now + 3600,
      }),
    ),
  );
  const unsigned = `${header}.${claims}`;
  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToArrayBuffer(sa.private_key),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, encoder.encode(unsigned));
  return `${unsigned}.${bytesToBase64Url(new Uint8Array(sig))}`;
}

async function getAccessToken(sa: ServiceAccountCredentials): Promise<string> {
  const assertion = await createServiceAccountJwt(sa);
  const res = await fetch(sa.token_uri || DEFAULT_TOKEN_URI, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  if (!res.ok) {
    throw new Error(`Service account OAuth failed (${res.status}): ${await res.text()}`);
  }
  const json = (await res.json()) as { access_token?: string };
  if (!json.access_token) throw new Error("Missing access_token from Google OAuth");
  return json.access_token;
}

export async function fetchFirestoreCollection(
  serviceAccountRaw: string,
  collectionName: string,
): Promise<Array<{ id: string; data: Record<string, unknown> }>> {
  const sa = parseServiceAccountJson(serviceAccountRaw);
  const token = await getAccessToken(sa);
  const docs: Array<{ id: string; data: Record<string, unknown> }> = [];
  let pageToken = "";
  let pages = 0;
  const MAX_PAGES = 50; // 50 x 300 = 15,000 docs hard cap (runaway-loop guard)

  do {
    pages += 1;
    if (pages > MAX_PAGES) {
      throw new Error(`Firestore collection "${collectionName}" exceeds ${MAX_PAGES} pages; refusing unbounded fetch`);
    }
    const url = new URL(
      `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(sa.project_id)}/databases/(default)/documents/${encodeURIComponent(collectionName)}`,
    );
    url.searchParams.set("pageSize", "300");
    if (pageToken) url.searchParams.set("pageToken", pageToken);

    const res = await fetch(url, {
      headers: { authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      throw new Error(`Firestore REST fetch failed (${res.status}): ${await res.text()}`);
    }

    const payload = (await res.json()) as {
      documents?: Array<{ name?: string; fields?: Record<string, Record<string, unknown>> }>;
      nextPageToken?: string;
    };
    for (const doc of payload.documents ?? []) {
      const id = (doc.name || "").split("/").pop() || "";
      docs.push({ id, data: decodeFirestoreFields(doc.fields) });
    }
    pageToken = payload.nextPageToken || "";
  } while (pageToken);

  return docs;
}
