import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { requireFeatureAccess } from "../../../lib/features-server";
import { writeAuditLog } from "../../../lib/audit";
import {
  PLAN_EDITABLE,
  PLAN_SELECT,
  REPORT_EDITABLE,
  buildPlanFields,
  loadPlanAccess,
  parsePlanImages,
  planSubmitProblem,
  reconcilePlanImages,
  serializePlan,
  type PlanFieldsBody,
  type PlanRow,
} from "../../../lib/leaders";

export const prerender = false;

export const GET: APIRoute = async ({ params, request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "profile");
  if (!gate.ok) return gate.response;
  const access = await loadPlanAccess(env.DB, gate.user, String(params.id ?? ""));
  if (!access || !(access.isOwner || access.isReviewer)) {
    return Response.json({ error: "Plan not found." }, { status: 404 });
  }
  return Response.json({ plan: serializePlan(access.plan) }, { headers: { "cache-control": "no-store" } });
};

/**
 * Leader edits. Plan fields are editable while draft / changes_requested;
 * report fields (reportMd, actualReach, image captions) while approved.
 * action: "submit" (plan -> review), "submit_report" (report -> review),
 * "cancel" (any state before publishing).
 */
export const PATCH: APIRoute = async ({ params, request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "profile");
  if (!gate.ok) return gate.response;
  const user = gate.user;
  const access = await loadPlanAccess(env.DB, user, String(params.id ?? ""));
  if (!access || !(access.isOwner || access.isReviewer)) {
    return Response.json({ error: "Plan not found." }, { status: 404 });
  }
  if (!access.isOwner) return Response.json({ error: "Only the plan's leader can edit it." }, { status: 403 });
  const plan = access.plan;

  const body = (await request.json().catch(() => ({}))) as PlanFieldsBody & {
    reportMd?: string;
    actualReach?: number;
    images?: unknown;
    action?: string;
  };
  const planKeys = ["title", "startsOn", "place", "venue", "audience", "expectedReach", "goals", "team", "needs"];
  const touchesPlan = planKeys.some((k) => (body as Record<string, unknown>)[k] !== undefined);
  const touchesReport = body.reportMd !== undefined || body.actualReach !== undefined || body.images !== undefined;

  let status = plan.status;
  if (body.action === "cancel") {
    if (status === "published" || status === "cancelled") {
      return Response.json({ error: "This plan can no longer be cancelled." }, { status: 409 });
    }
    status = "cancelled";
  }
  if (touchesPlan && !PLAN_EDITABLE.has(plan.status)) {
    return Response.json({ error: "The plan can only be changed while it is a draft or has been returned." }, { status: 409 });
  }
  if (touchesReport && !REPORT_EDITABLE.has(plan.status)) {
    return Response.json({ error: "The report can be written once the plan is approved." }, { status: 409 });
  }

  const built = buildPlanFields(plan, body);
  if (!built.ok) return Response.json({ error: built.error }, { status: 400 });
  const f = built.fields;
  const reportMd = body.reportMd !== undefined ? String(body.reportMd).trim().slice(0, 20000) : plan.report_md;
  const actualReach =
    body.actualReach !== undefined ? Math.max(0, Math.min(1_000_000, Math.floor(Number(body.actualReach) || 0))) : plan.actual_reach;
  let images = parsePlanImages(plan.images_json);
  if (body.images !== undefined) {
    const next = reconcilePlanImages(images, body.images);
    if (!next) return Response.json({ error: "images must be a list." }, { status: 400 });
    images = next;
  }

  if (body.action === "submit") {
    if (!PLAN_EDITABLE.has(plan.status)) return Response.json({ error: "This plan is not a draft." }, { status: 409 });
    const problem = planSubmitProblem(f);
    if (problem) return Response.json({ error: problem }, { status: 400 });
    status = "submitted";
  } else if (body.action === "submit_report") {
    if (plan.status !== "approved") return Response.json({ error: "Only approved plans take a report." }, { status: 409 });
    if (reportMd.length < 80) return Response.json({ error: "Write a few sentences about how it went (at least 80 characters)." }, { status: 400 });
    if (images.length === 0) return Response.json({ error: "Add at least one photo before submitting the report." }, { status: 400 });
    status = "report_submitted";
  } else if (body.action !== undefined && body.action !== "cancel") {
    return Response.json({ error: "Unknown action." }, { status: 400 });
  }

  await env.DB.prepare(
    `UPDATE outreach_plans SET title = ?1, starts_on = ?2, place = ?3, venue = ?4, audience = ?5, expected_reach = ?6,
       goals = ?7, team = ?8, needs = ?9, report_md = ?10, actual_reach = ?11, images_json = ?12, status = ?13,
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE id = ?14`,
  )
    .bind(f.title, f.starts_on, f.place, f.venue, f.audience, f.expected_reach, f.goals, f.team, f.needs,
      reportMd, actualReach, JSON.stringify(images), status, plan.id)
    .run();

  if (status !== plan.status) {
    await writeAuditLog(env, {
      actorId: user.id,
      actorEmail: user.email,
      action: `outreach_plan.${status}`,
      targetType: "outreach_plan",
      targetId: plan.id,
      metadata: { chapterCode: plan.chapter_code, from: plan.status },
    });
  }
  const row = await env.DB.prepare(`${PLAN_SELECT} WHERE p.id = ?1`).bind(plan.id).first<PlanRow>();
  return Response.json({ plan: row ? serializePlan(row) : null });
};

/** Drafts can be deleted outright; anything submitted is cancelled instead. */
export const DELETE: APIRoute = async ({ params, request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "profile");
  if (!gate.ok) return gate.response;
  const access = await loadPlanAccess(env.DB, gate.user, String(params.id ?? ""));
  if (!access || !access.isOwner) return Response.json({ error: "Plan not found." }, { status: 404 });
  if (access.plan.status !== "draft") {
    return Response.json({ error: "Only drafts can be deleted; cancel the plan instead." }, { status: 409 });
  }
  await env.DB.prepare("DELETE FROM outreach_plans WHERE id = ?1").bind(access.plan.id).run();
  return Response.json({ ok: true });
};
