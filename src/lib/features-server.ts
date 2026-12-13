import type {
  FeatureKey,
  FeatureMap,
  FeatureOverrides,
  GeoHiveEnv,
  SessionUser,
} from "./types";
import { getSessionUser } from "./session";
import {
  canApproveEmail,
  isActiveUser,
  parseFeatureOverrides,
  resolveUserCapabilities,
} from "./rbac";

export async function getGlobalFeatureFlags(db: D1Database): Promise<FeatureOverrides> {
  try {
    const row = await db
      .prepare("SELECT value_json FROM cms_configs WHERE key = 'geohive.feature_toggles' LIMIT 1")
      .first<{ value_json: string }>();
    return row ? parseFeatureOverrides(row.value_json) : {};
  } catch {
    return {};
  }
}

export async function userHasActiveFinanceGrant(db: D1Database, userId: string): Promise<boolean> {
  try {
    const row = await db
      .prepare(
        `SELECT fpg.id
         FROM finance_portfolio_grants fpg
         JOIN finance_portfolios fp ON fp.id = fpg.portfolio_id
         WHERE fpg.user_id = ?1
           AND fp.status = 'active'
           AND (fpg.expires_at IS NULL OR (date(fpg.expires_at) IS NOT NULL AND fpg.expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now')))
         LIMIT 1`,
      )
      .bind(userId)
      .first<{ id: string }>();
    if (row?.id) return true;
    // Global (read-only) finance viewers also unlock the Expenses & Budgets tab.
    const globalRow = await db
      .prepare(
        `SELECT id
         FROM finance_global_grants
         WHERE user_id = ?1
           AND (expires_at IS NULL OR (date(expires_at) IS NOT NULL AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now')))
         LIMIT 1`,
      )
      .bind(userId)
      .first<{ id: string }>();
    return Boolean(globalRow?.id);
  } catch {
    return false;
  }
}

export async function getEffectiveCapabilities(
  env: GeoHiveEnv,
  user: SessionUser | null,
): Promise<{
  globalFlags: FeatureOverrides;
  hasFinanceGrant: boolean;
  capabilities: FeatureMap;
}> {
  if (!isActiveUser(user)) {
    const empty = resolveUserCapabilities(null);
    return { globalFlags: {}, hasFinanceGrant: false, capabilities: empty };
  }

  const [globalFlags, hasFinanceGrant] = await Promise.all([
    getGlobalFeatureFlags(env.DB),
    userHasActiveFinanceGrant(env.DB, user.id),
  ]);

  return {
    globalFlags,
    hasFinanceGrant,
    capabilities: resolveUserCapabilities(user, globalFlags, hasFinanceGrant),
  };
}

/**
 * Email Oracle gate: only Core Admins (see canApproveEmail in rbac.ts) may
 * view the global outbox or approve/reject queued mail. Returns the same
 * 401/403 JSON shapes as requireFeatureAccess.
 */
export async function requireEmailApprover(
  env: GeoHiveEnv,
  request: Request,
): Promise<{ ok: true; user: SessionUser } | { ok: false; response: Response }> {
  const user = await getSessionUser(request, env);
  if (!isActiveUser(user)) {
    return { ok: false, response: Response.json({ error: "Unauthorized" }, { status: 401 }) };
  }
  if (!canApproveEmail(user)) {
    return {
      ok: false,
      response: Response.json(
        { error: "Forbidden: Email Oracle is restricted to Core Admins." },
        { status: 403 },
      ),
    };
  }
  return { ok: true, user };
}

export async function requireFeatureAccess(
  env: GeoHiveEnv,
  request: Request,
  feature: FeatureKey,
): Promise<
  | { ok: true; user: SessionUser; capabilities: FeatureMap; globalFlags: FeatureOverrides }
  | { ok: false; response: Response }
> {
  const user = await getSessionUser(request, env);
  if (!isActiveUser(user)) {
    return { ok: false, response: Response.json({ error: "Unauthorized" }, { status: 401 }) };
  }

  const { globalFlags, capabilities } = await getEffectiveCapabilities(env, user);
  if (!capabilities[feature]) {
    return {
      ok: false,
      response: Response.json({ error: `Forbidden: "${feature}" access is disabled for your account.` }, { status: 403 }),
    };
  }

  return {
    ok: true,
    user: { ...user, capabilities },
    capabilities,
    globalFlags,
  };
}
