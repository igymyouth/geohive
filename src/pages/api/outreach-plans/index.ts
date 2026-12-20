import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { requireFeatureAccess } from "../../../lib/features-server";
import { hasAllChapterScope, isCoreAdmin } from "../../../lib/rbac";
import { writeAuditLog } from "../../../lib/audit";
import { buildPlanFields, getLinkedMember, serializePlan, type PlanFieldsBody } from "../../../lib/leaders";
import type { OutreachPlanRecord } from "../../../lib/types";

export const prerender = false;

const SELECT = `SELECT p.*, m.full_name AS leader_name, m.slug AS leader_slug
                FROM outreach_plans p LEFT JOIN chapter_members m ON m.id = p.leader_member_id`;

/**
 * scope=mine (default): plans the caller leads or created.
 * scope=review: non-draft plans in chapters the caller can approve
 * (coordinators: own chapter; core admins: all).
 */
export const GET: APIRoute = async ({ request, url }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "profile");
  if (!gate.ok) return gate.response;
  const user = gate.user;
  const headers = { "cache-control": "no-store" };

  if (url.searchParams.get("scope") === "review") {
    // Every chapter for Core Admins and the I-GYM-wide coordinator (who also needs cms).
    const admin = isCoreAdmin(user) || (hasAllChapterScope(user) && Boolean(gate.capabilities.cms));
    if (!admin && !(gate.capabilities.cms && user.chapterCode)) {
      return Response.json({ error: "Forbidden." }, { status: 403 });
    }
    const where = `p.status NOT IN ('draft', 'cancelled') ${admin ? "" : "AND p.chapter_code = ?1"}`;
    const stmt = env.DB.prepare(`${SELECT} WHERE ${where} ORDER BY p.starts_on DESC LIMIT 300`);
    const rows = (await (admin ? stmt : stmt.bind(user.chapterCode)).all<OutreachPlanRecord>()).results ?? [];
    return Response.json({ plans: rows.map(serializePlan) }, { headers });
  }

  const member = await getLinkedMember(env.DB, user.id);
  const rows =
    (
      await env.DB.prepare(`${SELECT} WHERE p.created_by = ?1 OR (?2 != '' AND p.leader_member_id = ?2) ORDER BY p.starts_on DESC LIMIT 200`)
        .bind(user.id, member?.id ?? "")
        .all<OutreachPlanRecord>()
    ).results ?? [];
  return Response.json({ plans: rows.map(serializePlan), linked: Boolean(member) }, { headers });
};

/** Start a draft plan led by the caller's linked member profile. */
export const POST: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "profile");
  if (!gate.ok) return gate.response;
  const user = gate.user;

  const member = await getLinkedMember(env.DB, user.id);
  if (!member) {
    return Response.json(
      { error: "Your account is not linked to a youth leader record yet. Ask your coordinator to link it." },
      { status: 404 },
    );
  }
  const body = (await request.json().catch(() => ({}))) as PlanFieldsBody;
  const built = buildPlanFields(
    { title: "", starts_on: "", place: "", venue: "", audience: "", expected_reach: 0, goals: "", team: "", needs: "" },
    body,
  );
  if (!built.ok) return Response.json({ error: built.error }, { status: 400 });
  const f = built.fields;

  const id = `opl_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  await env.DB.prepare(
    `INSERT INTO outreach_plans (id, chapter_code, leader_member_id, created_by, title, starts_on, place, venue,
       audience, expected_reach, goals, team, needs)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)`,
  )
    .bind(id, member.chapter_code, member.id, user.id, f.title, f.starts_on, f.place, f.venue, f.audience,
      f.expected_reach, f.goals, f.team, f.needs)
    .run();

  await writeAuditLog(env, {
    actorId: user.id,
    actorEmail: user.email,
    action: "outreach_plan.created",
    targetType: "outreach_plan",
    targetId: id,
    metadata: { chapterCode: member.chapter_code, title: f.title },
  });
  const row = await env.DB.prepare(`${SELECT} WHERE p.id = ?1`).bind(id).first<OutreachPlanRecord>();
  return Response.json({ plan: row ? serializePlan(row) : null }, { status: 201 });
};
