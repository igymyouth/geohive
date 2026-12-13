import type { APIRoute } from "astro";
import { getRuntimeEnv } from "../../../lib/cf-env";
import { requireFeatureAccess } from "../../../lib/features-server";
import { isCoreAdmin } from "../../../lib/rbac";
import { normalizeCurrencyCode } from "../../../lib/finance";
import { requirePortfolioPermission } from "../../../lib/finance-server";
import { normalizeChapterCode, normalizeSlug } from "../../../lib/validation";
import { writeAuditLog } from "../../../lib/audit";
import type {
  FinancePermission,
  FinancePortfolioKind,
  FinancePortfolioRecord,
} from "../../../lib/types";

export const prerender = false;

const VALID_KINDS = new Set<FinancePortfolioKind>([
  "operations",
  "chapter",
  "event_grant",
  "infrastructure",
  "program",
]);
const VALID_PERMS = new Set<FinancePermission>(["viewer", "submitter", "approver", "manager"]);

export const POST: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "expenses");
  if (!gate.ok) return gate.response;

  const { user } = gate;
  const body = (await request.json().catch(() => ({}))) as {
    name?: string;
    slug?: string;
    description?: string;
    portfolioKind?: FinancePortfolioKind;
    parentPortfolioId?: string | null;
    chapterCode?: string | null;
    eventId?: string | null;
    currency?: string;
    budgetMinor?: number;
  };

  if (!isCoreAdmin(user)) {
    if (!body.parentPortfolioId) {
      return Response.json({ error: "Forbidden: Core Admin required for top-level portfolios." }, { status: 403 });
    }
    const parentGate = await requirePortfolioPermission(env, user, body.parentPortfolioId, "manager");
    if (!parentGate.ok) return parentGate.response;
  }

  const name = (body.name || "").trim();
  const slug = normalizeSlug(body.slug || name);
  if (name.length < 2 || name.length > 120) {
    return Response.json({ error: "Portfolio name must be 2–120 characters." }, { status: 400 });
  }
  if (!slug || slug.length < 2) {
    return Response.json({ error: "Valid portfolio slug required." }, { status: 400 });
  }

  const kind: FinancePortfolioKind = VALID_KINDS.has(body.portfolioKind as FinancePortfolioKind)
    ? body.portfolioKind!
    : "operations";
  const currency = normalizeCurrencyCode(body.currency);
  if (
    body.budgetMinor !== undefined &&
    body.budgetMinor !== null &&
    String(body.budgetMinor).trim() !== "" &&
    (!Number.isFinite(Number(body.budgetMinor)) || Number(body.budgetMinor) > 100_000_000_000 || Number(body.budgetMinor) < 0)
  ) {
    return Response.json({ error: "budgetMinor must be a finite number." }, { status: 400 });
  }
  const budgetMinor = Math.max(0, Math.floor(Number(body.budgetMinor || 0)));
  const chapterCode = normalizeChapterCode(body.chapterCode);
  const parentId = body.parentPortfolioId?.trim() || null;
  const eventId = body.eventId?.trim() || null;

  if (parentId) {
    const parentExists = await env.DB.prepare("SELECT id FROM finance_portfolios WHERE id = ?1")
      .bind(parentId)
      .first<{ id: string }>();
    if (!parentExists) return Response.json({ error: "Parent portfolio not found." }, { status: 400 });
  }
  if (eventId) {
    const eventExists = await env.DB.prepare("SELECT id FROM events WHERE id = ?1")
      .bind(eventId)
      .first<{ id: string }>();
    if (!eventExists) return Response.json({ error: "Referenced event not found." }, { status: 400 });
  }

  const id = `pf_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  try {
    await env.DB.prepare(
      `INSERT INTO finance_portfolios (
         id, slug, name, description, portfolio_kind, parent_portfolio_id,
         chapter_code, event_id, currency, budget_minor, created_by
       ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)`,
    )
      .bind(
        id,
        slug,
        name,
        (body.description || "").trim().slice(0, 500),
        kind,
        parentId,
        chapterCode,
        eventId,
        currency,
        budgetMinor,
        user.id,
      )
      .run();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("UNIQUE")) {
      return Response.json({ error: `Portfolio slug "${slug}" already exists.` }, { status: 409 });
    }
    throw err;
  }

  // If a non-core_admin sub-portfolio manager created it under a parent, auto-grant them manager on the child
  if (!isCoreAdmin(user)) {
    const grantId = `fgr_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    await env.DB.prepare(
      `INSERT INTO finance_portfolio_grants (id, portfolio_id, user_id, permission, created_by)
       VALUES (?1, ?2, ?3, 'manager', ?3)`,
    )
      .bind(grantId, id, user.id)
      .run();
  }

  await writeAuditLog(env, {
    actorId: user.id,
    actorEmail: user.email,
    action: "finance.portfolio_created",
    targetType: "finance_portfolio",
    targetId: id,
    metadata: { slug, name, kind, currency, budgetMinor },
  });

  const saved = await env.DB.prepare("SELECT * FROM finance_portfolios WHERE id = ?1")
    .bind(id)
    .first<FinancePortfolioRecord>();
  return Response.json({ portfolio: saved }, { status: 201 });
};

export const PATCH: APIRoute = async ({ request }) => {
  const env = await getRuntimeEnv();
  const gate = await requireFeatureAccess(env, request, "expenses");
  if (!gate.ok) return gate.response;

  const { user } = gate;
  const body = (await request.json().catch(() => ({}))) as {
    action?:
      | "update_portfolio"
      | "upsert_grant"
      | "remove_grant"
      | "add_link"
      | "remove_link"
      | "upsert_global_grant"
      | "remove_global_grant";
    portfolioId?: string;
    name?: string;
    description?: string;
    budgetMinor?: number;
    currency?: string;
    parentPortfolioId?: string | null;
    status?: "active" | "archived";
    userId?: string;
    permission?: FinancePermission;
    expiresAt?: string | null;
    targetPortfolioId?: string;
    linkType?: "linked" | "grant_source" | "co_funded";
    notes?: string;
  };

  // Global finance viewer grants are Core-Admin-only and need no portfolio context:
  // read-only visibility across every active portfolio (see finance_global_grants).
  if (body.action === "upsert_global_grant" || body.action === "remove_global_grant") {
    if (!isCoreAdmin(user)) {
      return Response.json({ error: "Forbidden: Core Admin required for global finance grants." }, { status: 403 });
    }
    const targetUserId = (body.userId || "").trim();
    if (!targetUserId) return Response.json({ error: "userId is required." }, { status: 400 });
    const targetUser = await env.DB.prepare("SELECT id, email FROM users WHERE id = ?1")
      .bind(targetUserId)
      .first<{ id: string; email: string }>();
    if (!targetUser) return Response.json({ error: "Target user not found." }, { status: 404 });

    if (body.action === "remove_global_grant") {
      await env.DB.prepare("DELETE FROM finance_global_grants WHERE user_id = ?1").bind(targetUserId).run();
      await writeAuditLog(env, {
        actorId: user.id,
        actorEmail: user.email,
        action: "finance.global_grant_removed",
        targetType: "finance_global_grant",
        targetId: targetUserId,
        metadata: { targetUserId, targetEmail: targetUser.email },
      });
      return Response.json({ ok: true });
    }

    const grantExpiresAt = body.expiresAt ? String(body.expiresAt).trim() : null;
    if (grantExpiresAt && Number.isNaN(Date.parse(grantExpiresAt))) {
      return Response.json({ error: "expiresAt must be a valid date." }, { status: 400 });
    }
    const gid = `fgg_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    await env.DB.prepare(
      `INSERT INTO finance_global_grants (id, user_id, permission, expires_at, created_by)
       VALUES (?1, ?2, 'viewer', ?3, ?4)
       ON CONFLICT(user_id) DO UPDATE SET
         permission = excluded.permission,
         expires_at = excluded.expires_at,
         created_by = excluded.created_by`,
    )
      .bind(gid, targetUserId, grantExpiresAt, user.id)
      .run();
    await writeAuditLog(env, {
      actorId: user.id,
      actorEmail: user.email,
      action: "finance.global_grant_upserted",
      targetType: "finance_global_grant",
      targetId: targetUserId,
      metadata: { targetUserId, targetEmail: targetUser.email, permission: "viewer", expiresAt: grantExpiresAt },
    });
    return Response.json({ ok: true });
  }

  const portfolioId = (body.portfolioId || "").trim();
  if (!portfolioId) return Response.json({ error: "portfolioId is required." }, { status: 400 });

  const access = await requirePortfolioPermission(env, user, portfolioId, "manager");
  if (!access.ok) return access.response;
  const existing = access.portfolio;

  if (body.action === "upsert_grant") {
    const targetUserId = (body.userId || "").trim();
    const perm = body.permission;
    if (!targetUserId || !VALID_PERMS.has(perm as FinancePermission)) {
      return Response.json({ error: "Valid userId and permission required." }, { status: 400 });
    }
    const targetUser = await env.DB.prepare("SELECT id, email FROM users WHERE id = ?1")
      .bind(targetUserId)
      .first<{ id: string; email: string }>();
    if (!targetUser) return Response.json({ error: "Target user not found." }, { status: 404 });

    const grantExpiresAt = body.expiresAt ? String(body.expiresAt).trim() : null;
    if (grantExpiresAt && Number.isNaN(Date.parse(grantExpiresAt))) {
      return Response.json({ error: "expiresAt must be a valid date." }, { status: 400 });
    }

    const gid = `fgr_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    await env.DB.prepare(
      `INSERT INTO finance_portfolio_grants (id, portfolio_id, user_id, permission, expires_at, created_by)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6)
       ON CONFLICT(portfolio_id, user_id) DO UPDATE SET
         permission = excluded.permission,
         expires_at = excluded.expires_at,
         created_by = excluded.created_by`,
    )
      .bind(gid, portfolioId, targetUserId, perm, grantExpiresAt, user.id)
      .run();

    await writeAuditLog(env, {
      actorId: user.id,
      actorEmail: user.email,
      action: "finance.grant_upserted",
      targetType: "finance_portfolio",
      targetId: portfolioId,
      metadata: { targetUserId, targetEmail: targetUser.email, permission: perm },
    });
    return Response.json({ ok: true });
  }

  if (body.action === "remove_grant") {
    const targetUserId = (body.userId || "").trim();
    if (!targetUserId) return Response.json({ error: "userId is required." }, { status: 400 });
    const targetGrant = await env.DB.prepare(
      "SELECT permission FROM finance_portfolio_grants WHERE portfolio_id = ?1 AND user_id = ?2",
    )
      .bind(portfolioId, targetUserId)
      .first<{ permission: string }>();
    if (targetGrant?.permission === "manager") {
      const managerCount = await env.DB.prepare(
        "SELECT COUNT(*) AS cnt FROM finance_portfolio_grants WHERE portfolio_id = ?1 AND permission = 'manager'",
      )
        .bind(portfolioId)
        .first<{ cnt: number }>();
      if ((managerCount?.cnt ?? 0) <= 1) {
        return Response.json({ error: "Cannot remove the last portfolio manager." }, { status: 400 });
      }
    }
    await env.DB.prepare(
      "DELETE FROM finance_portfolio_grants WHERE portfolio_id = ?1 AND user_id = ?2",
    )
      .bind(portfolioId, targetUserId)
      .run();

    await writeAuditLog(env, {
      actorId: user.id,
      actorEmail: user.email,
      action: "finance.grant_removed",
      targetType: "finance_portfolio",
      targetId: portfolioId,
      metadata: { targetUserId },
    });
    return Response.json({ ok: true });
  }

  if (body.action === "add_link") {
    const targetId = (body.targetPortfolioId || "").trim();
    if (!targetId || targetId === portfolioId) {
      return Response.json({ error: "Valid distinct targetPortfolioId is required." }, { status: 400 });
    }
    const targetAccess = await requirePortfolioPermission(env, user, targetId, "viewer");
    if (!targetAccess.ok) return targetAccess.response;

    const linkType =
      body.linkType === "grant_source" || body.linkType === "co_funded"
        ? body.linkType
        : "linked";
    const lid = `flk_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    await env.DB.prepare(
      `INSERT INTO finance_portfolio_links (id, source_portfolio_id, target_portfolio_id, link_type, notes, created_by)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6)
       ON CONFLICT(source_portfolio_id, target_portfolio_id) DO UPDATE SET
         link_type = excluded.link_type,
         notes = excluded.notes`,
    )
      .bind(lid, portfolioId, targetId, linkType, String(body.notes ?? "").trim().slice(0, 300), user.id)
      .run();
    await writeAuditLog(env, {
      actorId: user.id,
      actorEmail: user.email,
      action: "finance.link_added",
      targetType: "finance_portfolio",
      targetId: portfolioId,
      metadata: { targetPortfolioId: targetId, linkType },
    });
    return Response.json({ ok: true });
  }

  if (body.action === "remove_link") {
    const targetId = (body.targetPortfolioId || "").trim();
    if (!targetId) return Response.json({ error: "targetPortfolioId is required." }, { status: 400 });
    await env.DB.prepare(
      "DELETE FROM finance_portfolio_links WHERE source_portfolio_id = ?1 AND target_portfolio_id = ?2",
    )
      .bind(portfolioId, targetId)
      .run();
    await writeAuditLog(env, {
      actorId: user.id,
      actorEmail: user.email,
      action: "finance.link_removed",
      targetType: "finance_portfolio",
      targetId: portfolioId,
      metadata: { targetPortfolioId: targetId },
    });
    return Response.json({ ok: true });
  }

  // Default: update_portfolio
  const nextParent =
    body.parentPortfolioId !== undefined
      ? body.parentPortfolioId?.trim() || null
      : existing.parent_portfolio_id;
  if (nextParent === portfolioId) {
    return Response.json({ error: "Portfolio cannot be its own parent." }, { status: 400 });
  }
  if (nextParent) {
    const parentExists = await env.DB.prepare("SELECT id FROM finance_portfolios WHERE id = ?1")
      .bind(nextParent)
      .first<{ id: string }>();
    if (!parentExists) return Response.json({ error: "Parent portfolio not found." }, { status: 400 });
    // Cycle guard: walk the new parent's ancestry; meeting this portfolio
    // would close a loop.
    let cursor: string | null = nextParent;
    for (let depth = 0; cursor && depth < 20; depth++) {
      if (cursor === portfolioId) {
        return Response.json({ error: "Portfolio parent would create a cycle." }, { status: 400 });
      }
      const row: { parent_portfolio_id: string | null } | null = await env.DB.prepare(
        "SELECT parent_portfolio_id FROM finance_portfolios WHERE id = ?1",
      )
        .bind(cursor)
        .first<{ parent_portfolio_id: string | null }>();
      cursor = row?.parent_portfolio_id ?? null;
    }
  }
  if (body.currency !== undefined && normalizeCurrencyCode(body.currency) !== existing.currency) {
    return Response.json({ error: "Portfolio currency cannot be changed after creation." }, { status: 400 });
  }
  if (
    body.budgetMinor !== undefined &&
    body.budgetMinor !== null &&
    String(body.budgetMinor).trim() !== "" &&
    (!Number.isFinite(Number(body.budgetMinor)) || Number(body.budgetMinor) > 100_000_000_000 || Number(body.budgetMinor) < 0)
  ) {
    return Response.json({ error: "budgetMinor must be a finite number." }, { status: 400 });
  }

  await env.DB.prepare(
    `UPDATE finance_portfolios
     SET name = ?1,
         description = ?2,
         budget_minor = ?3,
         currency = ?4,
         parent_portfolio_id = ?5,
         status = ?6,
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE id = ?7`,
  )
    .bind(
      body.name !== undefined ? body.name.trim().slice(0, 120) : existing.name,
      body.description !== undefined ? body.description.trim().slice(0, 500) : existing.description,
      body.budgetMinor !== undefined ? Math.max(0, Math.floor(Number(body.budgetMinor))) : existing.budget_minor,
      body.currency !== undefined ? normalizeCurrencyCode(body.currency) : existing.currency,
      nextParent,
      body.status === "archived" || body.status === "active" ? body.status : existing.status,
      portfolioId,
    )
    .run();

  await writeAuditLog(env, {
    actorId: user.id,
    actorEmail: user.email,
    action: "finance.portfolio_updated",
    targetType: "finance_portfolio",
    targetId: portfolioId,
    metadata: {
      name: body.name ?? existing.name,
      budgetMinor: body.budgetMinor ?? existing.budget_minor,
      status: body.status ?? existing.status,
    },
  });

  const updated = await env.DB.prepare("SELECT * FROM finance_portfolios WHERE id = ?1")
    .bind(portfolioId)
    .first<FinancePortfolioRecord>();
  return Response.json({ portfolio: updated });
};
