import { signPayload, verifySignedPayload } from "./tickets";
import type { GeoHiveEnv } from "./types";

// HMAC-signed draft-preview tokens shared between GeoHive (mint + draft
// feed authorization) and igymweb (middleware cache-bypass gate). The
// token payload is { kind: "preview", slug, exp }; the igymweb copy of
// this logic lives in igymweb/src/lib/preview.ts and must stay in sync.

export const PREVIEW_TTL_SECONDS = 900;

export interface PreviewClaims {
  kind: "preview";
  slug: string;
  exp: number;
}

function previewSecret(env: Partial<GeoHiveEnv>): string {
  return env.PREVIEW_SIGNING_SECRET?.trim() ?? "";
}

export async function createPreviewToken(
  env: Partial<GeoHiveEnv>,
  slug: string,
): Promise<string | null> {
  const secret = previewSecret(env);
  if (secret.length < 16) return null;
  try {
    return await signPayload<PreviewClaims>(
      { kind: "preview", slug, exp: Math.floor(Date.now() / 1000) + PREVIEW_TTL_SECONDS },
      secret,
    );
  } catch {
    return null;
  }
}

export async function verifyPreviewToken(
  env: Partial<GeoHiveEnv>,
  token: string,
  expectedSlug?: string,
): Promise<PreviewClaims | null> {
  const secret = previewSecret(env);
  if (secret.length < 16 || !token) return null;
  const claims = await verifySignedPayload<PreviewClaims>(token, secret);
  if (!claims || claims.kind !== "preview") return null;
  if (typeof claims.exp !== "number" || claims.exp < Math.floor(Date.now() / 1000)) return null;
  if (typeof claims.slug !== "string" || claims.slug.length === 0) return null;
  if (expectedSlug && claims.slug !== expectedSlug) return null;
  return claims;
}
