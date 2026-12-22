import { writeAuditLog } from "./audit";
import { requireFeatureAccess } from "./features-server";
import {
  ONBOARDING_GLOBAL_CONFIG_KEY,
  onboardingConfigKey,
  parseOnboardingVariant,
  parseStoredOnboardingTemplates,
  resolveOnboardingTemplates,
  type StoredOnboardingTemplates,
} from "./onboarding";
import { canManageEvent, hasAllChapterScope } from "./rbac";
import type { CmsConfigRecord, GeoHiveEnv, SessionUser } from "./types";
import { normalizeChapterCode } from "./validation";

/**
 * Server helpers for member onboarding: chapter gate (cms capability +
 * own-chapter management, mirroring member link/unlink), template
 * resolution (chapter override -> global -> built-in default), and partial
 * template writes into cms_configs.
 */

export type ChapterGateResult =
  | { ok: true; user: SessionUser; code: string; chapterName: string }
  | { ok: false; response: Response };

export async function requireOnboardingChapter(
  env: GeoHiveEnv,
  request: Request,
  rawCode: string | null | undefined,
): Promise<ChapterGateResult> {
  const gate = await requireFeatureAccess(env, request, "cms");
  if (!gate.ok) return { ok: false, response: gate.response };
  const code = normalizeChapterCode(rawCode) ?? gate.user.chapterCode;
  if (!code) {
    return { ok: false, response: Response.json({ error: "Chapter code is required." }, { status: 400 }) };
  }
  if (!canManageEvent(gate.user, code)) {
    return {
      ok: false,
      response: Response.json({ error: "Forbidden for this chapter." }, { status: 403 }),
    };
  }
  const chapter = await env.DB.prepare("SELECT name FROM chapters WHERE code = ?1 LIMIT 1")
    .bind(code)
    .first<{ name: string }>()
    .catch(() => null);
  return { ok: true, user: gate.user, code, chapterName: chapter?.name?.trim() || code.toUpperCase() };
}

export type GlobalGateResult =
  | { ok: true; user: SessionUser }
  | { ok: false; response: Response };

/**
 * Gate for the Global (all-chapters) onboarding scope: same cms capability
 * as the chapter gate, plus all-chapter scope (Core Admins and the
 * I-GYM-wide coordinator). Each send still resolves the person's own
 * chapter server-side, so this never widens anyone past their scope.
 */
export async function requireOnboardingGlobalScope(
  env: GeoHiveEnv,
  request: Request,
): Promise<GlobalGateResult> {
  const gate = await requireFeatureAccess(env, request, "cms");
  if (!gate.ok) return { ok: false, response: gate.response };
  if (!hasAllChapterScope(gate.user)) {
    return {
      ok: false,
      response: Response.json(
        { error: "Forbidden: the global onboarding view needs all-chapter scope." },
        { status: 403 },
      ),
    };
  }
  return { ok: true, user: gate.user };
}

interface StoredConfigRow {
  stored: StoredOnboardingTemplates;
  version: number;
  exists: boolean;
}

async function loadStoredConfig(db: D1Database, key: string): Promise<StoredConfigRow> {
  const row = await db
    .prepare("SELECT value_json, version FROM cms_configs WHERE key = ?1 LIMIT 1")
    .bind(key)
    .first<{ value_json: string; version: number }>()
    .catch(() => null);
  if (!row) return { stored: {}, version: 0, exists: false };
  let parsed: unknown = {};
  try {
    parsed = JSON.parse(row.value_json);
  } catch {
    parsed = {};
  }
  return { stored: parseStoredOnboardingTemplates(parsed), version: row.version, exists: true };
}

export interface EffectiveOnboardingTemplates {
  templates: ReturnType<typeof resolveOnboardingTemplates>["templates"];
  sources: ReturnType<typeof resolveOnboardingTemplates>["sources"];
  /** Global stored templates resolved over built-in defaults (no chapter). */
  globalTemplates: ReturnType<typeof resolveOnboardingTemplates>["templates"];
  /** This chapter's stored override variants (absent variant = inherit). */
  chapterOverride: StoredOnboardingTemplates;
  globalVersion: number;
  chapterVersion: number;
  hasChapterOverride: boolean;
}

export async function loadEffectiveOnboardingTemplates(
  db: D1Database,
  chapterCode: string,
): Promise<EffectiveOnboardingTemplates> {
  const [globalRow, chapterRow] = await Promise.all([
    loadStoredConfig(db, ONBOARDING_GLOBAL_CONFIG_KEY),
    loadStoredConfig(db, onboardingConfigKey(chapterCode)),
  ]);
  const resolved = resolveOnboardingTemplates(globalRow.stored, chapterRow.stored);
  return {
    templates: resolved.templates,
    sources: resolved.sources,
    globalTemplates: resolveOnboardingTemplates(globalRow.stored, {}).templates,
    chapterOverride: chapterRow.stored,
    globalVersion: globalRow.version,
    chapterVersion: chapterRow.version,
    hasChapterOverride: Boolean(chapterRow.stored.google || chapterRow.stored.password),
  };
}

/** Global stored templates resolved over built-in defaults (no chapter). */
export async function loadGlobalOnboardingTemplates(
  db: D1Database,
): Promise<{
  templates: ReturnType<typeof resolveOnboardingTemplates>["templates"];
  sources: ReturnType<typeof resolveOnboardingTemplates>["sources"];
  globalVersion: number;
}> {
  const globalRow = await loadStoredConfig(db, ONBOARDING_GLOBAL_CONFIG_KEY);
  const resolved = resolveOnboardingTemplates(globalRow.stored, {});
  return { templates: resolved.templates, sources: resolved.sources, globalVersion: globalRow.version };
}

/** Partial write input: a variant object sets it, explicit null removes it. */
export interface OnboardingTemplatePatch {
  google?: unknown;
  password?: unknown;
}

export async function saveOnboardingTemplatePatch(
  env: GeoHiveEnv,
  actor: SessionUser,
  opts: {
    key: string;
    scope: "geohive";
    description: string;
    auditAction: string;
    auditTargetId: string;
    patch: OnboardingTemplatePatch;
    expectedVersion?: number;
  },
): Promise<{ ok: true; version: number; stored: StoredOnboardingTemplates } | { ok: false; status: number; error: string }> {
  const hasGoogle = Object.prototype.hasOwnProperty.call(opts.patch, "google");
  const hasPassword = Object.prototype.hasOwnProperty.call(opts.patch, "password");
  if (!hasGoogle && !hasPassword) {
    return { ok: false, status: 400, error: "Provide a google and/or password template variant." };
  }
  for (const [method, label] of [
    ["google", "Google"],
    ["password", "Email/password"],
  ] as const) {
    const value = opts.patch[method];
    if (value === undefined || value === null) continue;
    const parsed = parseOnboardingVariant(value, label);
    if (!parsed.ok) return { ok: false, status: 400, error: parsed.error };
  }

  const current = await loadStoredConfig(env.DB, opts.key);
  if (opts.expectedVersion !== undefined && current.exists && opts.expectedVersion !== current.version) {
    return { ok: false, status: 409, error: "Template was modified concurrently. Reload and try again." };
  }
  const next: StoredOnboardingTemplates = { ...current.stored };
  for (const method of ["google", "password"] as const) {
    if (!Object.prototype.hasOwnProperty.call(opts.patch, method)) continue;
    const value = opts.patch[method];
    if (value === null) {
      delete next[method];
    } else {
      const parsed = parseOnboardingVariant(value, method);
      if (parsed.ok) next[method] = parsed.variant;
    }
  }

  const saved = await upsertOnboardingConfigWithActor(env, actor.id, opts.key, opts.scope, opts.description, next, opts.expectedVersion);
  if (!saved.ok) return { ok: false, status: 409, error: saved.error };
  await writeAuditLog(env, {
    actorId: actor.id,
    actorEmail: actor.email,
    action: opts.auditAction,
    targetType: "cms_config",
    targetId: opts.auditTargetId,
    metadata: { key: opts.key, version: saved.version },
  });
  return { ok: true, version: saved.version, stored: next };
}

async function upsertOnboardingConfigWithActor(
  env: GeoHiveEnv,
  actorId: string,
  key: string,
  scope: CmsConfigRecord["scope"],
  description: string,
  next: StoredOnboardingTemplates,
  expectedVersion: number | undefined,
): Promise<{ ok: true; version: number } | { ok: false; error: string }> {
  const existing = await env.DB.prepare("SELECT version FROM cms_configs WHERE key = ?1 LIMIT 1")
    .bind(key)
    .first<{ version: number }>()
    .catch(() => null);
  const valueJson = JSON.stringify(next);
  if (!existing) {
    await env.DB.prepare(
      `INSERT INTO cms_configs (key, scope, value_json, description, version, updated_by)
       VALUES (?1, ?2, ?3, ?4, 1, ?5)`,
    )
      .bind(key, scope, valueJson, description, actorId)
      .run();
    return { ok: true, version: 1 };
  }
  const expected = expectedVersion !== undefined ? expectedVersion : existing.version;
  const upd = await env.DB.prepare(
    `UPDATE cms_configs SET value_json = ?1, description = ?2, version = version + 1, updated_by = ?3,
        updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
     WHERE key = ?4 AND version = ?5`,
  )
    .bind(valueJson, description, actorId, key, expected)
    .run()
    .catch(() => null);
  if ((upd?.meta?.changes ?? 0) === 0) {
    return { ok: false, error: "Template was modified concurrently. Reload and try again." };
  }
  return { ok: true, version: expected + 1 };
}
