import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { requireFeatureAccess } from "../../../lib/features-server";
import { hasAllChapterScope, isGlobalMediaAdmin } from "../../../lib/rbac";
import { parseB2Config } from "../../../lib/b2";
import { serializeMediaAsset } from "../../../lib/media-server";
import type { MediaAssetRecord } from "../../../lib/types";

export const prerender = false;

export const GET: APIRoute = async ({ request, url }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "media");
  if (!gate.ok) return gate.response;
  const user = gate.user;

  const visFilter = url.searchParams.get("visibility");
  const params: string[] = [];
  const clauses: string[] = [];

  if (visFilter === "public" || visFilter === "tlm") {
    params.push(visFilter);
    clauses.push(`visibility = ?${params.length}`);
  }

  // Global media admins (incl. Core Admins) list across all chapters; coordinators
  // see their chapter's assets plus their own, everyone else only their own.
  if (!isGlobalMediaAdmin(user) && !hasAllChapterScope(user)) {
    if (user.chapterCode) {
      params.push(user.chapterCode.toLowerCase());
      clauses.push(`(chapter_code = ?${params.length} OR uploaded_by = ?${params.length + 1})`);
      params.push(user.id);
    } else {
      params.push(user.id);
      clauses.push(`uploaded_by = ?${params.length}`);
    }
  }

  const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
  const stmt = env.DB.prepare(
    `SELECT * FROM media_assets ${where} ORDER BY created_at DESC LIMIT 200`,
  );
  const res =
    params.length > 0
      ? await stmt.bind(...params).all<MediaAssetRecord>()
      : await stmt.all<MediaAssetRecord>();

  return Response.json(
    {
      b2Configured: Boolean(parseB2Config(env)),
      assets: (res.results ?? []).map(serializeMediaAsset),
    },
    { headers: { "cache-control": "no-store" } },
  );
};
