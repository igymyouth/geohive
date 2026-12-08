import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../../lib/cf-env";
import { requireFeatureAccess } from "../../../../lib/features-server";
import { canManageLinkRow } from "../../../../lib/links";
import { renderQrSvg, type QrTheme } from "../../../../lib/qr";
import type { GeoLinkRecord } from "../../../../lib/types";

export const prerender = false;

export const GET: APIRoute = async ({ params, request, url }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "links");
  if (!gate.ok) return gate.response;

  const id = (params.id || "").trim();
  const link = await env.DB.prepare("SELECT * FROM links WHERE id = ?1").bind(id).first<GeoLinkRecord>();
  if (!link) {
    return new Response("Link not found.", { status: 404 });
  }
  if (!canManageLinkRow(gate.user, link.chapter_code)) {
    return new Response("Forbidden.", { status: 403 });
  }

  const theme: QrTheme = url.searchParams.get("theme") === "mono" ? "mono" : "survey";
  const targetUrl = link.short_slug
    ? `https://links.i-gymyouth.org/s/${link.short_slug}`
    : link.url;
  const label =
    url.searchParams.get("label") ??
    (link.short_slug ? `links.i-gymyouth.org/s/${link.short_slug}` : link.title.slice(0, 40));

  const svg = renderQrSvg(targetUrl, { theme, label });
  return new Response(svg, {
    status: 200,
    headers: {
      "content-type": "image/svg+xml; charset=utf-8",
      "cache-control": "private, no-store",
    },
  });
};
