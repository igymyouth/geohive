import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { requireFeatureAccess } from "../../../lib/features-server";
import { createPreviewToken, PREVIEW_TTL_SECONDS } from "../../../lib/preview";
import { normalizeSlug } from "../../../lib/validation";
import { writeAuditLog } from "../../../lib/audit";
import { isCoreAdmin } from "../../../lib/rbac";

export const prerender = false;

// Mint a short-lived HMAC preview token for a CMS page slug. The token
// authorizes igymweb's middleware to bypass the edge cache and GeoHive's
// public pages feed to return the draft row (see lib/preview.ts).
export const POST: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "cms");
  if (!gate.ok) return gate.response;
  // Drafts are Core-Admin-only (cms/pages GET hides them from other cms
  // holders); minting must not widen that boundary.
  if (!isCoreAdmin(gate.user)) {
    return Response.json({ error: "Forbidden: Core Admin required." }, { status: 403 });
  }

  const body = (await request.json().catch(() => ({}))) as { slug?: string };
  const slug = normalizeSlug(String(body.slug ?? ""));
  if (!slug || slug.length < 2) {
    return Response.json({ error: "Valid page slug is required." }, { status: 400 });
  }

  const existing = await env.DB.prepare("SELECT slug FROM cms_pages WHERE slug = ?1")
    .bind(slug)
    .first<{ slug: string }>();
  if (!existing) {
    return Response.json({ error: "CMS page not found." }, { status: 404 });
  }

  const token = await createPreviewToken(env, slug);
  if (!token) {
    return Response.json(
      { error: "Preview signing is not configured (PREVIEW_SIGNING_SECRET)." },
      { status: 503 },
    );
  }

  await writeAuditLog(env, {
    actorId: gate.user.id,
    actorEmail: gate.user.email,
    action: "cms.preview_token_minted",
    targetType: "cms_page",
    targetId: slug,
    metadata: { slug },
  });

  return Response.json(
    {
      token,
      slug,
      expiresInSeconds: PREVIEW_TTL_SECONDS,
      previewPath: `/p/${slug}?preview=${token}`,
    },
    { headers: { "cache-control": "no-store" } },
  );
};
