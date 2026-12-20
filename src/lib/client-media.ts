import type { MediaAssetRecord } from "./types";

export interface SerializedMediaAsset extends MediaAssetRecord {
  publicUrl: string | null;
  b2Uri: string;
}

const STREAM_LIMIT_BYTES = 95 * 1024 * 1024;

export async function optimizeImageToWebp(
  file: File,
  maxWidth = 1600,
  quality = 0.85,
): Promise<{ blob: Blob; filename: string; contentType: string; converted: boolean }> {
  const mime = (file.type || "").toLowerCase();
  if (mime !== "image/jpeg" && mime !== "image/png") {
    return {
      blob: file,
      filename: file.name,
      contentType: file.type || "application/octet-stream",
      converted: false,
    };
  }

  try {
    const bitmap = await createImageBitmap(file);
    const scale = maxWidth > 0 && bitmap.width > maxWidth ? maxWidth / bitmap.width : 1;
    const targetW = Math.max(1, Math.round(bitmap.width * scale));
    const targetH = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      bitmap.close();
      return { blob: file, filename: file.name, contentType: mime, converted: false };
    }

    ctx.drawImage(bitmap, 0, 0, targetW, targetH);
    bitmap.close();

    const webpBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/webp", quality),
    );
    if (!webpBlob || (scale === 1 && webpBlob.size >= file.size)) {
      return { blob: file, filename: file.name, contentType: mime, converted: false };
    }

    const baseName = file.name.replace(/\.[^.]+$/, "");
    return {
      blob: webpBlob,
      filename: `${baseName || "image"}.webp`,
      contentType: "image/webp",
      converted: true,
    };
  } catch {
    return { blob: file, filename: file.name, contentType: mime, converted: false };
  }
}

export async function uploadGeoHiveMedia(params: {
  file: File;
  visibility: "public" | "tlm";
  chapterCode?: string | null;
  collectionSlug?: string | null;
  convertWebp?: boolean;
  maxWidth?: number;
}): Promise<{ asset: SerializedMediaAsset; convertedWebp: boolean }> {
  const prepared =
    params.convertWebp !== false
      ? await optimizeImageToWebp(params.file, params.maxWidth ?? 1600)
      : {
          blob: params.file,
          filename: params.file.name,
          contentType: params.file.type || "application/octet-stream",
          converted: false,
        };

  if (prepared.blob.size <= STREAM_LIMIT_BYTES) {
    const qs = new URLSearchParams({
      filename: prepared.filename,
      visibility: params.visibility,
    });
    if (params.chapterCode) qs.set("chapterCode", params.chapterCode);
    if (params.collectionSlug) qs.set("collectionSlug", params.collectionSlug);

    const res = await fetch(`/api/media/upload?${qs.toString()}`, {
      method: "PUT",
      headers: { "content-type": prepared.contentType },
      body: prepared.blob,
    });
    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      asset?: SerializedMediaAsset;
    };
    if (!res.ok || !data.asset) {
      throw new Error(data.error || `Upload failed (${res.status})`);
    }
    return { asset: data.asset, convertedWebp: prepared.converted };
  }

  // >95 MiB files: request presigned S3 PUT URL straight to B2
  const reqRes = await fetch("/api/media/upload-url", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      filename: prepared.filename,
      contentType: prepared.contentType,
      visibility: params.visibility,
      chapterCode: params.chapterCode || null,
      collectionSlug: params.collectionSlug || null,
      bytes: prepared.blob.size,
    }),
  });
  const reqData = (await reqRes.json().catch(() => ({}))) as {
    error?: string;
    uploadUrl?: string;
    objectKey?: string;
    filename?: string;
    contentType?: string;
    visibility?: "public" | "tlm";
    chapterCode?: string | null;
  };
  if (!reqRes.ok || !reqData.uploadUrl || !reqData.objectKey) {
    throw new Error(reqData.error || "Could not create B2 presigned upload URL.");
  }

  const putRes = await fetch(reqData.uploadUrl, {
    method: "PUT",
    headers: { "content-type": reqData.contentType || prepared.contentType },
    body: prepared.blob,
  });
  if (!putRes.ok) {
    throw new Error(`Direct B2 upload failed (${putRes.status}). Check bucket CORS s3_put rules.`);
  }

  const compRes = await fetch("/api/media/complete", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      objectKey: reqData.objectKey,
      filename: reqData.filename || prepared.filename,
      contentType: reqData.contentType || prepared.contentType,
      visibility: reqData.visibility || params.visibility,
      chapterCode: reqData.chapterCode ?? params.chapterCode ?? null,
      bytes: prepared.blob.size,
    }),
  });
  const compData = (await compRes.json().catch(() => ({}))) as {
    error?: string;
    asset?: SerializedMediaAsset;
  };
  if (!compRes.ok || !compData.asset) {
    throw new Error(compData.error || "Failed to finalize media asset record.");
  }

  return { asset: compData.asset, convertedWebp: prepared.converted };
}

/**
 * Self-service image upload (own portrait, own outreach photos): shrink in the
 * browser, then POST the bytes to a profile-scoped endpoint. The server caps
 * these at 2 MB, so large originals must shrink first.
 */
export async function uploadSelfServiceImage<T = unknown>(
  endpoint: string,
  file: File,
  maxWidth: number,
): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  const mime = (file.type || "").toLowerCase();
  if (!["image/jpeg", "image/png", "image/webp"].includes(mime)) {
    return { ok: false, error: "Choose a JPEG, PNG or WebP image." };
  }
  const optimized = await optimizeImageToWebp(file, maxWidth, 0.82);
  if (optimized.blob.size > 2 * 1024 * 1024) {
    return { ok: false, error: "That image is still over 2 MB after shrinking. Try a smaller one." };
  }
  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "content-type": optimized.contentType },
    body: optimized.blob,
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) return { ok: false, error: data.error || `Upload failed (HTTP ${res.status}).` };
  return { ok: true, data };
}
