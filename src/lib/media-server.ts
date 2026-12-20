import type { GeoHiveEnv, MediaAssetRecord, SessionUser } from "./types";
import { canManageEvent, coversChapter, getEffectiveBaseRole, hasAllChapterScope, isActiveUser, isGlobalMediaAdmin } from "./rbac";
import { normalizeChapterCode } from "./validation";
import { writeAuditLog } from "./audit";
import {
  buildMediaObjectKey,
  isAllowedMediaMime,
  sanitizeMediaFilename,
  type MediaVisibility,
} from "./b2";

export const MAX_STREAM_UPLOAD_BYTES = 95 * 1024 * 1024; // 95 MiB (inside Cloudflare 100 MiB request limit)
export const MAX_PRESIGNED_UPLOAD_BYTES = 500 * 1024 * 1024; // 500 MiB direct B2 presigned PUT limit

export function buildMediaPublicUrl(objectKey: string): string {
  return `/api/media/public/${objectKey.split("/").map(encodeURIComponent).join("/")}`;
}

export function canUserManageAsset(user: SessionUser, chapterCode: string | null): boolean {
  if (!isActiveUser(user)) return false;
  if (isGlobalMediaAdmin(user)) return true;
  if (getEffectiveBaseRole(user) !== "chapter_coordinator") return false;
  return coversChapter(user, chapterCode);
}

export function validateUploadParams(
  user: SessionUser,
  params: {
    filename?: string | null;
    contentType?: string | null;
    visibility?: string | null;
    chapterCode?: string | null;
    collectionSlug?: string | null;
    bytes?: number | null;
    maxBytes: number;
  },
):
  | {
      ok: true;
      filename: string;
      contentType: string;
      visibility: MediaVisibility;
      chapterCode: string | null;
      collectionSlug: string | null;
      objectKey: string;
    }
  | { ok: false; status: number; error: string } {
  const globalMedia = isGlobalMediaAdmin(user);
  if (!globalMedia && !(isActiveUser(user) && getEffectiveBaseRole(user) === "chapter_coordinator")) {
    return { ok: false, status: 403, error: "Coordinator, Media Admin, or Core Admin role required." };
  }

  const visibility: MediaVisibility = params.visibility === "tlm" ? "tlm" : "public";
  const rawChapter = normalizeChapterCode(params.chapterCode);
  // Global media admins (incl. Core Admins) may choose any chapter scope or none (global);
  // coordinators are forced to their own chapter.
  // The I-GYM-wide coordinator (no chapter) may also pick any chapter.
  const anyChapter = globalMedia || hasAllChapterScope(user);
  const chapterCode = anyChapter ? rawChapter : normalizeChapterCode(user.chapterCode);

  if (!anyChapter && rawChapter && rawChapter !== chapterCode) {
    return { ok: false, status: 403, error: "Forbidden for another chapter." };
  }
  if (!anyChapter && visibility === "public" && !chapterCode) {
    return { ok: false, status: 403, error: "Chapter coordinators must scope uploads to their chapter." };
  }

  const contentType = (params.contentType || "").split(";")[0].trim().toLowerCase();
  if (!isAllowedMediaMime(contentType, visibility)) {
    return { ok: false, status: 400, error: `Unsupported media content-type: ${contentType || "unknown"}` };
  }

  const bytes = params.bytes ?? 0;
  if (!Number.isFinite(bytes) || bytes < 0 || bytes > params.maxBytes) {
    return {
      ok: false,
      status: 413,
      error: `File exceeds limit (${Math.round(params.maxBytes / (1024 * 1024))} MiB max).`,
    };
  }

  const filename = sanitizeMediaFilename(params.filename || "upload");
  const collectionSlug = params.collectionSlug ? params.collectionSlug.trim().slice(0, 80) : null;
  const objectKey = buildMediaObjectKey({
    visibility,
    chapterCode,
    collectionSlug,
    filename,
  });

  return {
    ok: true,
    filename,
    contentType,
    visibility,
    chapterCode,
    collectionSlug,
    objectKey,
  };
}

export async function recordMediaAsset(
  env: GeoHiveEnv,
  user: SessionUser,
  params: {
    objectKey: string;
    filename: string;
    contentType: string;
    bytes: number;
    visibility: MediaVisibility;
    chapterCode: string | null;
    tlmItemId?: string | null;
  },
): Promise<MediaAssetRecord> {
  const id = `med_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const tlmItemId = params.tlmItemId?.trim() || null;

  await env.DB.prepare(
    `INSERT INTO media_assets (
       id, object_key, filename, content_type, bytes, visibility, chapter_code, tlm_item_id, uploaded_by
     ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)`,
  )
    .bind(
      id,
      params.objectKey,
      params.filename,
      params.contentType,
      Math.max(0, Math.floor(params.bytes)),
      params.visibility,
      params.chapterCode,
      tlmItemId,
      user.id,
    )
    .run();

  await writeAuditLog(env, {
    actorId: user.id,
    actorEmail: user.email,
    action: "media.uploaded",
    targetType: "media_asset",
    targetId: id,
    metadata: {
      objectKey: params.objectKey,
      visibility: params.visibility,
      contentType: params.contentType,
      bytes: params.bytes,
    },
  });

  const saved = await env.DB.prepare("SELECT * FROM media_assets WHERE id = ?1")
    .bind(id)
    .first<MediaAssetRecord>();
  return saved!;
}

export function serializeMediaAsset(asset: MediaAssetRecord) {
  return {
    ...asset,
    publicUrl: asset.visibility === "public" ? buildMediaPublicUrl(asset.object_key) : null,
    b2Uri: `b2://${asset.object_key}`,
  };
}

export function buildB2ProxyResponse(
  upstream: Response,
  opts: {
    filename: string;
    contentType?: string;
    cacheControl: string;
    inline: boolean;
  },
): Response {
  const headers = new Headers();
  const type = opts.contentType || upstream.headers.get("content-type") || "application/octet-stream";
  headers.set("content-type", type);
  headers.set("cache-control", opts.cacheControl);
  headers.set("x-content-type-options", "nosniff");

  const safeName = opts.filename.replace(/["\r\n]/g, "_");
  headers.set("content-disposition", `${opts.inline ? "inline" : "attachment"}; filename="${safeName}"`);

  for (const h of ["content-length", "content-range", "accept-ranges", "etag", "last-modified"]) {
    const val = upstream.headers.get(h);
    if (val) headers.set(h, val);
  }

  return new Response(upstream.body, {
    status: upstream.status,
    headers,
  });
}

export async function canUserAccessAssetDelete(
  env: GeoHiveEnv,
  user: SessionUser,
  asset: MediaAssetRecord,
): Promise<boolean> {
  if (isGlobalMediaAdmin(user)) return true;
  if (!isActiveUser(user) || user.role !== "chapter_coordinator") return false;
  if (asset.uploaded_by === user.id) return true;
  if (asset.chapter_code && canManageEvent(user, asset.chapter_code)) return true;
  if (asset.tlm_item_id) {
    const col = await env.DB.prepare(
      "SELECT c.chapter_code FROM tlm_items i JOIN tlm_collections c ON c.id = i.collection_id WHERE i.id = ?1",
    )
      .bind(asset.tlm_item_id)
      .first<{ chapter_code: string | null }>();
    if (col && canManageEvent(user, col.chapter_code)) return true;
  }
  return false;
}
