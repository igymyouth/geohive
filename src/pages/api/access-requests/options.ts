import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { listClaimableMembers } from "../../../lib/access-requests";

export const prerender = false;

/**
 * Choices for the "Request access" form: published chapters, and for one
 * chapter the published member records nobody has claimed yet (names are
 * already public on i-gymyouth.org).
 */
export const GET: APIRoute = async ({ url }) => {
  const env = await getRuntimeEnv();
  const headers = { "cache-control": "no-store" };
  const chapter = (url.searchParams.get("chapter") || "").trim().toLowerCase();
  if (chapter) {
    if (!/^[a-z]{2,8}$/.test(chapter)) return Response.json({ error: "Unknown chapter." }, { status: 400, headers });
    return Response.json({ members: await listClaimableMembers(env.DB, chapter) }, { headers });
  }
  const rows = await env.DB.prepare("SELECT code, name FROM chapters WHERE published = 1 ORDER BY name ASC").all<{
    code: string;
    name: string;
  }>();
  return Response.json({ chapters: rows.results ?? [] }, { headers });
};
