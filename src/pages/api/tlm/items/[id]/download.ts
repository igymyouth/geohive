import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../../../lib/cf-env";
import { resolveTlmActor } from "../../../../../lib/tlm-server";
import { canAccessTlmCollection, isTlmItemReleased } from "../../../../../lib/tlm";
import { canManageEvent } from "../../../../../lib/rbac";
import { getB2Object, isSafeObjectKey, parseB2Config } from "../../../../../lib/b2";
import { buildB2ProxyResponse } from "../../../../../lib/media-server";
import type {
  MediaAssetRecord,
  TlmCollectionRecord,
  TlmGrantRecord,
  TlmItemRecord,
} from "../../../../../lib/types";

export const prerender = false;

export const GET: APIRoute = async ({ params, request, url }) => {
  const env = await getRuntimeEnv();
  const itemId = (params.id || "").trim();
  if (!itemId) return Response.json({ error: "Material id is required." }, { status: 400 });

  const item = await env.DB.prepare("SELECT * FROM tlm_items WHERE id = ?1")
    .bind(itemId)
    .first<TlmItemRecord>();
  if (!item) return Response.json({ error: "Material item not found." }, { status: 404 });

  const col = await env.DB.prepare("SELECT * FROM tlm_collections WHERE id = ?1")
    .bind(item.collection_id)
    .first<TlmCollectionRecord>();
  if (!col) return Response.json({ error: "Collection not found." }, { status: 404 });

  const grantsRes = await env.DB.prepare("SELECT * FROM tlm_grants WHERE collection_id = ?1")
    .bind(col.id)
    .all<TlmGrantRecord>();

  const ticketToken = url.searchParams.get("t");
  const actor = await resolveTlmActor(env, request, ticketToken);
  const isManager = actor.kind === "user" && canManageEvent(actor.user, col.chapter_code);

  if (!isManager && (!canAccessTlmCollection(col, grantsRes.results ?? [], actor) || !isTlmItemReleased(item))) {
    return Response.json({ error: "You do not have access to this material." }, { status: 403 });
  }

  const b2UriKey = item.resource_url.startsWith("b2://")
    ? item.resource_url.slice(5).trim()
    : "";

  // Only consult the tlm_item_id linkage when the item has no external
  // resource URL (b2:// or empty). For http(s) items a stale linked asset
  // must never shadow the item's own external resource.
  const resourceUrl = (item.resource_url || "").trim();
  const asset = b2UriKey
    ? await env.DB.prepare("SELECT * FROM media_assets WHERE object_key = ?1")
        .bind(b2UriKey)
        .first<MediaAssetRecord>()
    : !resourceUrl
      ? await env.DB.prepare(
          "SELECT * FROM media_assets WHERE tlm_item_id = ?1 ORDER BY created_at DESC LIMIT 1",
        )
          .bind(item.id)
          .first<MediaAssetRecord>()
      : null;

  const objectKey = asset?.object_key || b2UriKey;
  if (!objectKey || !isSafeObjectKey(objectKey)) {
    // External redirect fallback: re-validate legacy rows before redirecting
    // so a stored javascript:/data: URL can never become an open redirect.
    if (item.resource_url && !item.resource_url.startsWith("b2://")) {
      try {
        const parsed = new URL(item.resource_url);
        if (
          (parsed.protocol === "https:" || parsed.protocol === "http:") &&
          parsed.hostname &&
          !parsed.username &&
          !parsed.password
        ) {
          return Response.redirect(parsed.toString(), 302);
        }
      } catch {
        // Fall through to the 404 below.
      }
    }
    return Response.json({ error: "No downloadable binary attached to this item." }, { status: 404 });
  }

  if (!parseB2Config(env)) {
    return Response.json({ error: "Backblaze B2 is not configured." }, { status: 503 });
  }

  const upstream = await getB2Object(env, objectKey, request.headers.get("range"));
  if (!upstream.ok && upstream.status !== 206) {
    return Response.json({ error: "B2 file fetch failed." }, { status: upstream.status === 404 ? 404 : 502 });
  }

  const filename = asset?.filename || objectKey.split("/").pop() || "resource";
  const contentType = asset?.content_type || upstream.headers.get("content-type") || "application/octet-stream";
  const forceDownload = url.searchParams.get("download") === "1";
  const canInline =
    !forceDownload &&
    (contentType === "application/pdf" || contentType.startsWith("image/") || contentType.startsWith("video/"));

  return buildB2ProxyResponse(upstream, {
    filename,
    contentType,
    cacheControl: "private, no-store",
    inline: canInline,
  });
};
