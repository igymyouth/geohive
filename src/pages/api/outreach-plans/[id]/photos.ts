import type { APIRoute } from "astro";
import { isDemoMode } from "../../../../lib/demo";
import { getRuntimeEnv } from "../../../../lib/cf-env";
import { requireFeatureAccess } from "../../../../lib/features-server";
import { writeAuditLog } from "../../../../lib/audit";
import {
  MAX_PLAN_IMAGES,
  PLAN_SELECT,
  REPORT_EDITABLE,
  loadPlanAccess,
  parsePlanImages,
  readSelfServiceImage,
  serializePlan,
  storeSelfServiceImage,
  type PlanRow,
} from "../../../../lib/leaders";

export const prerender = false;

/** Add one photo (browser-resized) to an approved plan's report. */
export const POST: APIRoute = async ({ params, request, url }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "profile");
  if (!gate.ok) return gate.response;
  const user = gate.user;
  const access = await loadPlanAccess(env.DB, user, String(params.id ?? ""));
  if (!access || !access.isOwner) return Response.json({ error: "Plan not found." }, { status: 404 });
  const plan = access.plan;
  if (!REPORT_EDITABLE.has(plan.status)) {
    return Response.json({ error: "Photos can be added once the plan is approved." }, { status: 409 });
  }
  const images = parsePlanImages(plan.images_json);
  if (images.length >= MAX_PLAN_IMAGES) {
    return Response.json({ error: `A report can have at most ${MAX_PLAN_IMAGES} photos.` }, { status: 409 });
  }

  const img = await readSelfServiceImage(request);
  if (!img.ok) return Response.json({ error: img.error }, { status: img.status });
  const stored = await storeSelfServiceImage(env, user, {
    chapterCode: plan.chapter_code,
    filename: `outreach-${plan.id}-${images.length + 1}`,
    contentType: img.contentType,
    bytes: img.bytes,
    demo: isDemoMode(env, url),
  });
  if (!stored.ok) return Response.json({ error: stored.error }, { status: stored.status });

  images.push({
    url: stored.url,
    alt: (url.searchParams.get("alt") || "").trim().slice(0, 200),
    caption: (url.searchParams.get("caption") || "").trim().slice(0, 300),
  });
  await env.DB.prepare(
    "UPDATE outreach_plans SET images_json = ?1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?2",
  )
    .bind(JSON.stringify(images), plan.id)
    .run();
  await writeAuditLog(env, {
    actorId: user.id,
    actorEmail: user.email,
    action: "outreach_plan.photo_uploaded",
    targetType: "outreach_plan",
    targetId: plan.id,
    metadata: { url: stored.url, bytes: img.bytes.byteLength },
  });
  const row = await env.DB.prepare(`${PLAN_SELECT} WHERE p.id = ?1`).bind(plan.id).first<PlanRow>();
  return Response.json({ plan: row ? serializePlan(row) : null }, { status: 201 });
};
