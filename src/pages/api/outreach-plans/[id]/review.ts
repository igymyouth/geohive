import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../../lib/cf-env";
import { requireFeatureAccess } from "../../../../lib/features-server";
import { writeAuditLog } from "../../../../lib/audit";
import { igymwebEventsPurgeUrls, purgeWaitUntil, queueCachePurge } from "../../../../lib/cf-purge";
import {
  PLAN_SELECT,
  loadPlanAccess,
  memberPagePurgeUrls,
  publishPlanAsStory,
  serializePlan,
  type PlanRow,
} from "../../../../lib/leaders";
import type { ChapterMemberRecord, OutreachPlanStatus } from "../../../../lib/types";

export const prerender = false;

/**
 * Chapter coordinators (own chapter) and core admins:
 *  - approve:          submitted -> approved (shows as upcoming on the website)
 *  - request_changes:  submitted -> changes_requested, or
 *                      report_submitted -> approved (report reopened), note required
 *  - publish:          report_submitted -> published (creates the outreach story)
 */
export const POST: APIRoute = async ({ params, request, locals }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "cms");
  if (!gate.ok) return gate.response;
  const user = gate.user;
  const access = await loadPlanAccess(env.DB, user, String(params.id ?? ""));
  if (!access) return Response.json({ error: "Plan not found." }, { status: 404 });
  if (!access.isReviewer) return Response.json({ error: "Forbidden for this chapter." }, { status: 403 });
  const plan = access.plan;

  const body = (await request.json().catch(() => ({}))) as { action?: string; note?: string };
  const note = String(body.note ?? "").trim().slice(0, 1000);
  let next: OutreachPlanStatus;
  let outreachItemId = plan.outreach_item_id;
  let storySlug = "";

  if (body.action === "approve") {
    if (plan.status !== "submitted") return Response.json({ error: "Only submitted plans can be approved." }, { status: 409 });
    next = "approved";
  } else if (body.action === "request_changes") {
    if (!note) return Response.json({ error: "Add a note saying what to change." }, { status: 400 });
    if (plan.status === "submitted") next = "changes_requested";
    else if (plan.status === "report_submitted") next = "approved";
    else return Response.json({ error: "Nothing is waiting for review." }, { status: 409 });
  } else if (body.action === "publish") {
    if (plan.status !== "report_submitted") {
      return Response.json({ error: "Only submitted reports can be published." }, { status: 409 });
    }
    const leader = plan.leader_member_id
      ? await env.DB.prepare("SELECT id, full_name, role_title FROM chapter_members WHERE id = ?1")
          .bind(plan.leader_member_id)
          .first<Pick<ChapterMemberRecord, "id" | "full_name" | "role_title">>()
      : null;
    const chapter = await env.DB.prepare("SELECT name FROM chapters WHERE code = ?1")
      .bind(plan.chapter_code)
      .first<{ name: string }>();
    const story = await publishPlanAsStory(env, plan, leader ?? null, chapter?.name ?? plan.chapter_code.toUpperCase(), user.id);
    outreachItemId = story.id;
    storySlug = story.slug;
    next = "published";
  } else {
    return Response.json({ error: 'action must be "approve", "request_changes" or "publish".' }, { status: 400 });
  }

  await env.DB.prepare(
    `UPDATE outreach_plans SET status = ?1, review_note = ?2, reviewed_by = ?3,
       reviewed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), outreach_item_id = ?4,
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE id = ?5`,
  )
    .bind(next, note, user.id, outreachItemId, plan.id)
    .run();

  // Approved plans appear as upcoming outreach; published ones as stories.
  if (next === "approved" || next === "published") {
    queueCachePurge(
      env,
      "igymweb",
      [...igymwebEventsPurgeUrls(storySlug || undefined, plan.chapter_code), ...memberPagePurgeUrls(plan.leader_slug)],
      purgeWaitUntil(locals),
    );
  }

  await writeAuditLog(env, {
    actorId: user.id,
    actorEmail: user.email,
    action: `outreach_plan.review_${body.action}`,
    targetType: "outreach_plan",
    targetId: plan.id,
    metadata: { chapterCode: plan.chapter_code, from: plan.status, to: next, outreachItemId, note },
  });
  const row = await env.DB.prepare(`${PLAN_SELECT} WHERE p.id = ?1`).bind(plan.id).first<PlanRow>();
  return Response.json({ plan: row ? serializePlan(row) : null, storySlug: storySlug || null });
};
