import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { getSessionUser } from "../../../lib/session";
import { isCoreAdmin, canCreateEvent } from "../../../lib/rbac";
import { parseB2Config } from "../../../lib/b2";
import { serializeMediaAsset } from "../../../lib/media-server";
import type { MediaAssetRecord } from "../../../lib/types";

export const prerender = false;

export const GET: APIRoute = async ({ request, url }) => {
  const env = await getRuntimeEnv();
  const user = await getSessionUser(request, env);
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (!isCoreAdmin(user) && !canCreateEvent(user, user.chapterCode)) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  const visFilter = url.searchParams.get("visibility");
  const params: string[] = [];
  const clauses: string[] = [];

  if (visFilter === "public" || visFilter === "tlm") {
    params.push(visFilter);
    clauses.push(`visibility = ?${params.length}`);
  }

  if (!isCoreAdmin(user)) {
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
