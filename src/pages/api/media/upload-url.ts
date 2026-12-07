import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { requireFeatureAccess } from "../../../lib/features-server";
import { createB2PresignedUrl, parseB2Config } from "../../../lib/b2";
import { MAX_PRESIGNED_UPLOAD_BYTES, validateUploadParams } from "../../../lib/media-server";

export const prerender = false;

export const POST: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "media");
  if (!gate.ok) return gate.response;
  const user = gate.user;

  const b2Config = parseB2Config(env);
  if (!b2Config) {
    return Response.json({ error: "Backblaze B2 is not configured." }, { status: 503 });
  }

  const body = (await request.json().catch(() => ({}))) as {
    filename?: string;
    contentType?: string;
    visibility?: string;
    chapterCode?: string | null;
    collectionSlug?: string | null;
    bytes?: number;
  };

  const check = validateUploadParams(user, {
    filename: body.filename,
    contentType: body.contentType,
    visibility: body.visibility,
    chapterCode: body.chapterCode,
    collectionSlug: body.collectionSlug,
    bytes: typeof body.bytes === "number" ? body.bytes : 1,
    maxBytes: MAX_PRESIGNED_UPLOAD_BYTES,
  });

  if (!check.ok) {
    return Response.json({ error: check.error }, { status: check.status });
  }

  const uploadUrl = await createB2PresignedUrl(b2Config, {
    method: "PUT",
    objectKey: check.objectKey,
    contentType: check.contentType,
    expiresSeconds: 300,
  });

  return Response.json({
    uploadUrl,
    objectKey: check.objectKey,
    filename: check.filename,
    contentType: check.contentType,
    visibility: check.visibility,
    chapterCode: check.chapterCode,
    expiresInSeconds: 300,
  });
};
