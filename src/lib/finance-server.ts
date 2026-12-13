import type {
  FinanceEntryAllocationRecord,
  FinanceEntryRecord,
  FinanceGlobalGrantRecord,
  FinancePersonRecord,
  FinancePermission,
  FinancePortfolioGrantRecord,
  FinancePortfolioLinkRecord,
  FinancePortfolioRecord,
  GeoHiveEnv,
  SessionUser,
} from "./types";
import { isCoreAdmin } from "./rbac";
import { hasPortfolioPermission, isFinanceGrantActive } from "./finance";

/** Active global finance viewer grant for a user, if any (fail-closed on bad expiry). */
export async function getActiveFinanceGlobalGrant(
  env: GeoHiveEnv,
  userId: string,
): Promise<FinanceGlobalGrantRecord | null> {
  const grant = await env.DB.prepare("SELECT * FROM finance_global_grants WHERE user_id = ?1 LIMIT 1")
    .bind(userId)
    .first<FinanceGlobalGrantRecord>();
  if (!grant || !isFinanceGrantActive(grant)) return null;
  return grant;
}

export async function getUserPortfolioPermissions(
  env: GeoHiveEnv,
  user: SessionUser,
): Promise<{
  portfolios: FinancePortfolioRecord[];
  permissions: Map<string, FinancePermission>;
}> {
  if (isCoreAdmin(user)) {
    const res = await env.DB.prepare(
      "SELECT * FROM finance_portfolios ORDER BY status ASC, name ASC",
    ).all<FinancePortfolioRecord>();
    const portfolios = res.results ?? [];
    const permissions = new Map<string, FinancePermission>();
    for (const p of portfolios) {
      permissions.set(p.id, "manager");
    }
    return { portfolios, permissions };
  }

  const [grantsRes, globalGrant] = await Promise.all([
    env.DB.prepare("SELECT * FROM finance_portfolio_grants WHERE user_id = ?1")
      .bind(user.id)
      .all<FinancePortfolioGrantRecord>(),
    getActiveFinanceGlobalGrant(env, user.id),
  ]);

  const activeGrants = (grantsRes.results ?? []).filter((g) => isFinanceGrantActive(g));
  if (activeGrants.length === 0 && !globalGrant) {
    return { portfolios: [], permissions: new Map() };
  }

  const permMap = new Map<string, FinancePermission>();
  for (const g of activeGrants) {
    permMap.set(g.portfolio_id, g.permission);
  }

  // Global viewers see every active portfolio at viewer level; any per-portfolio
  // grants they also hold keep their stronger permission.
  if (globalGrant) {
    const allRes = await env.DB.prepare(
      "SELECT * FROM finance_portfolios WHERE status = 'active' ORDER BY name ASC",
    ).all<FinancePortfolioRecord>();
    const allPortfolios = allRes.results ?? [];
    const permissions = new Map<string, FinancePermission>();
    for (const p of allPortfolios) {
      permissions.set(p.id, permMap.get(p.id) ?? "viewer");
    }
    return { portfolios: allPortfolios, permissions };
  }

  const placeholders = activeGrants.map((_, idx) => `?${idx + 1}`).join(",");
  const pfRes = await env.DB.prepare(
    `SELECT * FROM finance_portfolios
     WHERE id IN (${placeholders}) AND status = 'active'
     ORDER BY name ASC`,
  )
    .bind(...activeGrants.map((g) => g.portfolio_id))
    .all<FinancePortfolioRecord>();

  return {
    portfolios: pfRes.results ?? [],
    permissions: permMap,
  };
}

export async function requirePortfolioPermission(
  env: GeoHiveEnv,
  user: SessionUser,
  portfolioId: string,
  required: FinancePermission,
): Promise<
  | { ok: true; portfolio: FinancePortfolioRecord; permission: FinancePermission }
  | { ok: false; response: Response }
> {
  const portfolio = await env.DB.prepare("SELECT * FROM finance_portfolios WHERE id = ?1")
    .bind(portfolioId)
    .first<FinancePortfolioRecord>();
  if (!portfolio) {
    return { ok: false, response: Response.json({ error: "Portfolio not found." }, { status: 404 }) };
  }

  if (isCoreAdmin(user)) {
    return { ok: true, portfolio, permission: "manager" };
  }

  if (portfolio.status !== "active") {
    return { ok: false, response: Response.json({ error: "Forbidden on archived portfolio." }, { status: 403 }) };
  }

  const grant = await env.DB.prepare(
    "SELECT * FROM finance_portfolio_grants WHERE portfolio_id = ?1 AND user_id = ?2 LIMIT 1",
  )
    .bind(portfolio.id, user.id)
    .first<FinancePortfolioGrantRecord>();

  if (grant && isFinanceGrantActive(grant) && hasPortfolioPermission(grant.permission, required)) {
    return { ok: true, portfolio, permission: grant.permission };
  }

  // Global viewers are read-only everywhere: viewer-level checks pass on any
  // active portfolio, everything stronger still needs a per-portfolio grant.
  if (required === "viewer" && (await getActiveFinanceGlobalGrant(env, user.id))) {
    return { ok: true, portfolio, permission: "viewer" };
  }

  return {
    ok: false,
    response: Response.json(
      { error: `Forbidden: "${required}" permission required on this portfolio.` },
      { status: 403 },
    ),
  };
}

/**
 * People picker options for assignee/executor/beneficiary fields.
 * Core Admins get the full roster; everyone else gets only themselves, users
 * holding grants on their visible portfolios, and users already referenced by
 * entries in those portfolios (submitter/approver/assignee/executor/beneficiary).
 */
async function getFinancePeople(
  env: GeoHiveEnv,
  user: SessionUser,
  portfolioIds: string[],
): Promise<FinancePersonRecord[]> {
  if (isCoreAdmin(user)) {
    const res = await env.DB.prepare(
      "SELECT id, email, display_name FROM users ORDER BY display_name ASC, email ASC",
    ).all<FinancePersonRecord>();
    return res.results ?? [];
  }

  // Separate simple queries (deduped/sorted in JS) rather than one UNION —
  // keeps D1 parameter handling boring and portable.
  const placeholders = portfolioIds.map((_, idx) => `?${idx + 1}`).join(",");
  const columns = [
    "submitted_by",
    "approved_by",
    "assigned_to_user_id",
    "executor_user_id",
    "beneficiary_user_id",
  ] as const;

  const [selfRes, grantRes, ...entryPeopleRes] = await Promise.all([
    env.DB.prepare("SELECT id, email, display_name FROM users WHERE id = ?1")
      .bind(user.id)
      .all<FinancePersonRecord>(),
    env.DB.prepare(
      `SELECT DISTINCT u.id, u.email, u.display_name FROM finance_portfolio_grants g
       JOIN users u ON u.id = g.user_id WHERE g.portfolio_id IN (${placeholders})`,
    )
      .bind(...portfolioIds)
      .all<FinancePersonRecord>(),
    ...columns.map((column) =>
      env.DB.prepare(
        `SELECT DISTINCT u.id, u.email, u.display_name FROM finance_entries e
         JOIN users u ON u.id = e.${column} WHERE e.portfolio_id IN (${placeholders})`,
      )
        .bind(...portfolioIds)
        .all<FinancePersonRecord>(),
    ),
  ]);

  const byId = new Map<string, FinancePersonRecord>();
  for (const res of [selfRes, grantRes, ...entryPeopleRes]) {
    for (const person of res.results ?? []) byId.set(person.id, person);
  }
  return [...byId.values()].sort(
    (a, b) => a.display_name.localeCompare(b.display_name) || a.email.localeCompare(b.email),
  );
}

export async function getFinanceWorkspaceData(env: GeoHiveEnv, user: SessionUser) {
  const { portfolios, permissions } = await getUserPortfolioPermissions(env, user);
  if (portfolios.length === 0) {
    return {
      portfolios: [] as Array<FinancePortfolioRecord & { myPermission: FinancePermission }>,
      entries: [] as FinanceEntryRecord[],
      links: [] as FinancePortfolioLinkRecord[],
      grants: [] as Array<FinancePortfolioGrantRecord & { user_email: string; user_name: string }>,
      people: [] as FinancePersonRecord[],
      allocations: [] as FinanceEntryAllocationRecord[],
      globalGrants: [] as Array<FinanceGlobalGrantRecord & { user_email: string; user_name: string }>,
    };
  }

  const ids = portfolios.map((p) => p.id);
  const placeholders = ids.map((_, idx) => `?${idx + 1}`).join(",");
  const managerIds = portfolios
    .filter((p) => hasPortfolioPermission(permissions.get(p.id), "manager"))
    .map((p) => p.id);

  const [entriesRes, linksRes, grantsRes, peopleRes, allocationsRes, globalGrantsRes] = await Promise.all([
    env.DB.prepare(
      `SELECT * FROM finance_entries
       WHERE portfolio_id IN (${placeholders})
       ORDER BY created_at DESC LIMIT 10000`,
    )
      .bind(...ids)
      .all<FinanceEntryRecord>(),
    env.DB.prepare(
      `SELECT * FROM finance_portfolio_links
       WHERE source_portfolio_id IN (${placeholders})
          OR target_portfolio_id IN (${placeholders})`,
    )
      .bind(...ids)
      .all<FinancePortfolioLinkRecord>(),
    managerIds.length > 0
      ? env.DB.prepare(
          `SELECT g.*, u.email AS user_email, u.display_name AS user_name
           FROM finance_portfolio_grants g
           JOIN users u ON u.id = g.user_id
           WHERE g.portfolio_id IN (${managerIds.map((_, idx) => `?${idx + 1}`).join(",")})
           ORDER BY g.created_at DESC`,
        )
          .bind(...managerIds)
          .all<FinancePortfolioGrantRecord & { user_email: string; user_name: string }>()
      : Promise.resolve({ results: [] as Array<FinancePortfolioGrantRecord & { user_email: string; user_name: string }> }),
    getFinancePeople(env, user, ids),
    env.DB.prepare(
      `SELECT a.* FROM finance_entry_allocations a
       JOIN finance_entries e ON e.id = a.entry_id
       WHERE e.portfolio_id IN (${placeholders})`,
    )
      .bind(...ids)
      .all<FinanceEntryAllocationRecord>(),
    // Global grant roster is Core-Admin-only management data.
    isCoreAdmin(user)
      ? env.DB.prepare(
          `SELECT g.*, u.email AS user_email, u.display_name AS user_name
           FROM finance_global_grants g
           JOIN users u ON u.id = g.user_id
           ORDER BY g.created_at DESC`,
        ).all<FinanceGlobalGrantRecord & { user_email: string; user_name: string }>()
      : Promise.resolve({
          results: [] as Array<FinanceGlobalGrantRecord & { user_email: string; user_name: string }>,
        }),
  ]);

  return {
    portfolios: portfolios.map((p) => ({
      ...p,
      myPermission: permissions.get(p.id)!,
    })),
    entries: entriesRes.results ?? [],
    links: linksRes.results ?? [],
    grants: grantsRes.results ?? [],
    people: peopleRes,
    allocations: allocationsRes.results ?? [],
    globalGrants: globalGrantsRes.results ?? [],
  };
}
