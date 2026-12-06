import type { GeoHiveEnv } from "./types";
import { normalizeChapterCode, normalizeSlug } from "./validation";

export interface B2Config {
  endpoint: string;
  region: string;
  bucket: string;
  keyId: string;
  appKey: string;
}

export type MediaVisibility = "public" | "tlm";

const encoder = new TextEncoder();

const PUBLIC_ALLOWED_MIMES = new Set([
  "image/webp",
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/avif",
  "video/mp4",
  "video/webm",
  "application/pdf",
]);

const TLM_ALLOWED_MIMES = new Set([
  ...PUBLIC_ALLOWED_MIMES,
  "text/csv",
  "text/plain",
  "application/json",
  "application/zip",
  "application/x-zip-compressed",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
]);

export function parseB2Config(env: Partial<GeoHiveEnv>): B2Config | null {
  const endpointRaw = (env.B2_ENDPOINT || "").trim();
  const bucket = (env.B2_BUCKET || "").trim();
  const keyId = (env.B2_KEY_ID || "").trim();
  const appKey = (env.B2_APP_KEY || "").trim();
  if (!endpointRaw || !bucket || !keyId || !appKey) return null;

  const endpoint = endpointRaw.replace(/^https?:\/\//i, "").replace(/\/+$/, "");
  const regionMatch = endpoint.match(/^s3\.([a-z0-9-]+)\.backblazeb2\.com$/i);
  const region = regionMatch ? regionMatch[1].toLowerCase() : "us-east-1";

  return { endpoint, region, bucket, keyId, appKey };
}

export function isAllowedMediaMime(contentType: string, visibility: MediaVisibility): boolean {
  const norm = contentType.split(";")[0].trim().toLowerCase();
  if (!norm) return false;
  return visibility === "tlm" ? TLM_ALLOWED_MIMES.has(norm) : PUBLIC_ALLOWED_MIMES.has(norm);
}

export function sanitizeMediaFilename(rawName: string): string {
  const trimmed = rawName.trim().split(/[/\\]/).pop() || "upload";
  const lastDot = trimmed.lastIndexOf(".");
  const base = lastDot > 0 ? trimmed.slice(0, lastDot) : trimmed;
  const ext = lastDot > 0 ? trimmed.slice(lastDot + 1).toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 10) : "";
  const safeBase = (normalizeSlug(base) || "file").slice(0, 60);
  return ext ? `${safeBase}.${ext}` : safeBase;
}

export function buildMediaObjectKey(params: {
  visibility: MediaVisibility;
  chapterCode?: string | null;
  collectionSlug?: string | null;
  filename: string;
  now?: Date;
}): string {
  const now = params.now ?? new Date();
  const yyyyMm = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  const nonce = crypto.randomUUID().replace(/-/g, "").slice(0, 12);
  const safeName = sanitizeMediaFilename(params.filename);

  if (params.visibility === "tlm") {
    const scope = normalizeSlug(params.collectionSlug || "") || "general";
    return `tlm/${scope}/${yyyyMm}/${nonce}-${safeName}`;
  }
  const chap = normalizeChapterCode(params.chapterCode) || "global";
  return `public/${chap}/${yyyyMm}/${nonce}-${safeName}`;
}

export function isSafeObjectKey(objectKey: string, requiredPrefix?: string): boolean {
  const clean = objectKey.trim();
  if (!clean || clean.startsWith("/") || clean.includes("..") || clean.includes("\\") || /[\x00-\x1F]/.test(clean)) {
    return false;
  }
  if (requiredPrefix && !clean.startsWith(requiredPrefix)) {
    return false;
  }
  return /^[a-zA-Z0-9._/-]+$/.test(clean);
}

function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function encodeS3Path(path: string): string {
  return path
    .split("/")
    .map((seg) => encodeRfc3986(seg))
    .join("/");
}

function toHex(bytes: ArrayBuffer | Uint8Array): string {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let out = "";
  for (let i = 0; i < arr.length; i++) {
    out += arr[i].toString(16).padStart(2, "0");
  }
  return out;
}

async function sha256Hex(data: string | Uint8Array): Promise<string> {
  const bytes = typeof data === "string" ? encoder.encode(data) : data;
  const copy = new Uint8Array(bytes.length);
  copy.set(bytes);
  const digest = await crypto.subtle.digest("SHA-256", copy);
  return toHex(digest);
}

async function hmacSha256(key: ArrayBuffer | Uint8Array | string, msg: string): Promise<ArrayBuffer> {
  const keyBytes =
    typeof key === "string"
      ? encoder.encode(key)
      : key instanceof Uint8Array
        ? key
        : new Uint8Array(key);
  const keyCopy = new Uint8Array(keyBytes.length);
  keyCopy.set(keyBytes);
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    keyCopy,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return crypto.subtle.sign("HMAC", cryptoKey, encoder.encode(msg));
}

async function deriveSigV4Key(secret: string, dateStamp: string, region: string): Promise<ArrayBuffer> {
  const kDate = await hmacSha256(`AWS4${secret}`, dateStamp);
  const kRegion = await hmacSha256(kDate, region);
  const kService = await hmacSha256(kRegion, "s3");
  return hmacSha256(kService, "aws4_request");
}

function formatAmzDate(date: Date): { amzDate: string; dateStamp: string } {
  const iso = date.toISOString().replace(/[:-]|\.\d{3}/g, "");
  return { amzDate: iso, dateStamp: iso.slice(0, 8) };
}

function buildCanonicalQuery(params: Record<string, string>): string {
  return Object.entries(params)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`)
    .join("&");
}

export async function signB2Request(
  config: B2Config,
  params: {
    method: "GET" | "HEAD" | "PUT" | "DELETE";
    objectKey: string;
    query?: Record<string, string>;
    headers?: Record<string, string>;
    payloadHash?: string;
    now?: Date;
  },
): Promise<{ url: string; headers: Record<string, string> }> {
  const { amzDate, dateStamp } = formatAmzDate(params.now ?? new Date());
  const payloadHash = params.payloadHash || "UNSIGNED-PAYLOAD";
  const canonicalUri = `/${encodeS3Path(`${config.bucket}/${params.objectKey}`)}`;
  const canonicalQuery = buildCanonicalQuery(params.query ?? {});

  const headerMap = new Map<string, string>();
  headerMap.set("host", config.endpoint);
  headerMap.set("x-amz-date", amzDate);
  headerMap.set("x-amz-content-sha256", payloadHash);

  const outboundHeaders: Record<string, string> = {
    "x-amz-date": amzDate,
    "x-amz-content-sha256": payloadHash,
  };

  if (params.headers) {
    for (const [k, v] of Object.entries(params.headers)) {
      const lower = k.trim().toLowerCase();
      const val = v.trim();
      if (!val) continue;
      headerMap.set(lower, val);
      outboundHeaders[lower] = val;
    }
  }

  const sortedHeaderKeys = [...headerMap.keys()].sort();
  const canonicalHeaders = sortedHeaderKeys.map((k) => `${k}:${headerMap.get(k)}\n`).join("");
  const signedHeaders = sortedHeaderKeys.join(";");

  const canonicalRequest = [
    params.method,
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");

  const credentialScope = `${dateStamp}/${config.region}/s3/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    await sha256Hex(canonicalRequest),
  ].join("\n");

  const signingKey = await deriveSigV4Key(config.appKey, dateStamp, config.region);
  const signature = toHex(await hmacSha256(signingKey, stringToSign));

  outboundHeaders.authorization =
    `AWS4-HMAC-SHA256 Credential=${config.keyId}/${credentialScope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const url = `https://${config.endpoint}${canonicalUri}${canonicalQuery ? `?${canonicalQuery}` : ""}`;
  return { url, headers: outboundHeaders };
}

export async function createB2PresignedUrl(
  config: B2Config,
  params: {
    method: "GET" | "PUT";
    objectKey: string;
    expiresSeconds?: number;
    contentType?: string;
    now?: Date;
  },
): Promise<string> {
  const { amzDate, dateStamp } = formatAmzDate(params.now ?? new Date());
  const expires = Math.max(30, Math.min(3600, Math.floor(params.expiresSeconds ?? 300)));
  const credentialScope = `${dateStamp}/${config.region}/s3/aws4_request`;
  const canonicalUri = `/${encodeS3Path(`${config.bucket}/${params.objectKey}`)}`;

  const headerPairs: Array<[string, string]> = [["host", config.endpoint]];
  if (params.method === "PUT" && params.contentType) {
    headerPairs.push(["content-type", params.contentType.trim().toLowerCase()]);
  }
  headerPairs.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

  const signedHeaders = headerPairs.map(([k]) => k).join(";");
  const canonicalHeaders = headerPairs.map(([k, v]) => `${k}:${v}\n`).join("");

  const queryParams: Record<string, string> = {
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${config.keyId}/${credentialScope}`,
    "X-Amz-Date": amzDate,
    "X-Amz-Expires": String(expires),
    "X-Amz-SignedHeaders": signedHeaders,
  };

  const canonicalQuery = buildCanonicalQuery(queryParams);
  const canonicalRequest = [
    params.method,
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    "UNSIGNED-PAYLOAD",
  ].join("\n");

  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    await sha256Hex(canonicalRequest),
  ].join("\n");

  const signingKey = await deriveSigV4Key(config.appKey, dateStamp, config.region);
  const signature = toHex(await hmacSha256(signingKey, stringToSign));

  return `https://${config.endpoint}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

export async function putB2Object(
  env: Partial<GeoHiveEnv>,
  params: {
    objectKey: string;
    contentType: string;
    contentLength?: number;
    body: ReadableStream<Uint8Array> | Uint8Array | ArrayBuffer;
  },
): Promise<{ ok: boolean; status: number; etag?: string; error?: string }> {
  const config = parseB2Config(env);
  if (!config) return { ok: false, status: 503, error: "Backblaze B2 is not configured." };

  const headers: Record<string, string> = { "content-type": params.contentType };
  if (typeof params.contentLength === "number" && params.contentLength > 0) {
    headers["content-length"] = String(params.contentLength);
  }

  const signed = await signB2Request(config, {
    method: "PUT",
    objectKey: params.objectKey,
    headers,
  });

  const res = await fetch(signed.url, {
    method: "PUT",
    headers: signed.headers,
    body: params.body as BodyInit,
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    return { ok: false, status: res.status, error: `B2 upload failed (${res.status}): ${text.slice(0, 200)}` };
  }
  return { ok: true, status: res.status, etag: res.headers.get("etag") || undefined };
}

export async function getB2Object(
  env: Partial<GeoHiveEnv>,
  objectKey: string,
  rangeHeader?: string | null,
): Promise<Response> {
  const config = parseB2Config(env);
  if (!config) {
    return Response.json({ error: "Backblaze B2 is not configured." }, { status: 503 });
  }

  const headers: Record<string, string> = {};
  if (rangeHeader) headers.range = rangeHeader;

  const signed = await signB2Request(config, {
    method: "GET",
    objectKey,
    headers,
  });

  return fetch(signed.url, { method: "GET", headers: signed.headers });
}

export async function deleteB2Object(
  env: Partial<GeoHiveEnv>,
  objectKey: string,
): Promise<{ ok: boolean; status: number; error?: string }> {
  const config = parseB2Config(env);
  if (!config) return { ok: false, status: 503, error: "Backblaze B2 is not configured." };

  const signed = await signB2Request(config, {
    method: "DELETE",
    objectKey,
  });

  const res = await fetch(signed.url, { method: "DELETE", headers: signed.headers });
  if (!res.ok && res.status !== 404) {
    const text = await res.text().catch(() => "");
    return { ok: false, status: res.status, error: `B2 delete failed (${res.status}): ${text.slice(0, 200)}` };
  }
  return { ok: true, status: res.status };
}
