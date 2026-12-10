import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { requireFeatureAccess } from "../../../lib/features-server";
import { parseB2Config, putB2Object } from "../../../lib/b2";
import {
  MAX_STREAM_UPLOAD_BYTES,
  recordMediaAsset,
  serializeMediaAsset,
  validateUploadParams,
} from "../../../lib/media-server";

export const prerender = false;

export const PUT: APIRoute = async ({ request, url }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "media");
  if (!gate.ok) return gate.response;
  const user = gate.user;
  if (!parseB2Config(env)) {
    return Response.json({ error: "Backblaze B2 is not configured." }, { status: 503 });
  }

  const lengthHeader = Number(request.headers.get("content-length") || "0");
  const check = validateUploadParams(user, {
    filename: url.searchParams.get("filename"),
    contentType: request.headers.get("content-type"),
    visibility: url.searchParams.get("visibility"),
    chapterCode: url.searchParams.get("chapterCode"),
    collectionSlug: url.searchParams.get("collectionSlug"),
    bytes: Number.isFinite(lengthHeader) ? lengthHeader : 0,
    maxBytes: MAX_STREAM_UPLOAD_BYTES,
  });

  if (!check.ok) {
    return Response.json({ error: check.error }, { status: check.status });
  }

  let bodyBytes = lengthHeader;
  let countedBytes = 0;
  let streamExceeded = false;
  let uploadBody: ReadableStream<Uint8Array> | Uint8Array | null = request.body;
  if (!uploadBody) {
    return Response.json({ error: "Empty request body." }, { status: 400 });
  }

  // If browser/client omitted Content-Length, buffer within the 95 MiB cap safely
  if (!Number.isFinite(bodyBytes) || bodyBytes <= 0) {
    const buf = new Uint8Array(await request.arrayBuffer());
    if (buf.byteLength === 0 || buf.byteLength > MAX_STREAM_UPLOAD_BYTES) {
      return Response.json({ error: "Upload must be between 1 byte and 95 MiB." }, { status: 400 });
    }
    bodyBytes = buf.byteLength;
    countedBytes = buf.byteLength;
    uploadBody = buf;
  } else {
    // Count actual streamed bytes instead of trusting Content-Length, and
    // abort the stream as soon as the cap is exceeded.
    const counter = new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        countedBytes += chunk.byteLength;
        if (countedBytes > MAX_STREAM_UPLOAD_BYTES) {
          streamExceeded = true;
          controller.error(new Error("Upload exceeds size limit"));
          return;
        }
        controller.enqueue(chunk);
      },
    });
    uploadBody = request.body!.pipeThrough(counter);
  }

  let putRes: Awaited<ReturnType<typeof putB2Object>>;
  try {
    putRes = await putB2Object(env, {
      objectKey: check.objectKey,
      contentType: check.contentType,
      contentLength: bodyBytes,
      body: uploadBody,
    });
  } catch {
    if (streamExceeded || countedBytes > MAX_STREAM_UPLOAD_BYTES) {
      return Response.json({ error: "Upload must be between 1 byte and 95 MiB." }, { status: 413 });
    }
    return Response.json({ error: "Storage upload failed." }, { status: 502 });
  }

  if (!putRes.ok) {
    if (streamExceeded || countedBytes > MAX_STREAM_UPLOAD_BYTES) {
      return Response.json({ error: "Upload must be between 1 byte and 95 MiB." }, { status: 413 });
    }
    return Response.json({ error: "Storage upload failed." }, { status: 502 });
  }

  const recordedBytes = countedBytes > 0 ? countedBytes : bodyBytes;
  if (recordedBytes <= 0 || recordedBytes > MAX_STREAM_UPLOAD_BYTES) {
    return Response.json({ error: "Upload must be between 1 byte and 95 MiB." }, { status: 400 });
  }

  const asset = await recordMediaAsset(env, user, {
    objectKey: check.objectKey,
    filename: check.filename,
    contentType: check.contentType,
    bytes: recordedBytes,
    visibility: check.visibility,
    chapterCode: check.chapterCode,
    tlmItemId: url.searchParams.get("tlmItemId"),
  });

  return Response.json({ asset: serializeMediaAsset(asset) }, { status: 201 });
};
