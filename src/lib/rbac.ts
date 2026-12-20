import type {
  BaseUserRole,
  FeatureKey,
  FeatureMap,
  FeatureOverrides,
  SessionUser,
} from "./types";

export const ALL_FEATURES: readonly FeatureKey[] = [
  "events",
  "cms",
  "tlm",
  "media",
  "configs",
  "deploys",
  "applications",
  "expenses",
  "roles",
  "email",
  "profile",
  "links",
];

const ALLOWED_FEATURE_SET = new Set<string>(ALL_FEATURES);

export function normalizeRoleSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "_")
    .replace(/^[_-]+|[_-]+$/g, "")
    .slice(0, 48);
}

function rawBaseRole(user: SessionUser): BaseUserRole {
  if (
    user.baseRole === "core_admin" ||
    user.baseRole === "chapter_coordinator" ||
    user.baseRole === "member"
  ) {
    return user.baseRole;
  }
  if (user.role === "core_admin" || user.role === "chapter_coordinator") {
    return user.role;
  }
  return "member";
}

/**
 * The I-GYM coordinator: a chapter_coordinator with no chapter assigned. They
 * lead the organisation, so they hold the same powers as a Core Admin (see
 * getEffectiveBaseRole); screens still call them "I-GYM Coordinator".
 */
export function isLeadCoordinator(user: SessionUser | null): boolean {
  return Boolean(user && rawBaseRole(user) === "chapter_coordinator" && !user.chapterCode);
}

export function getEffectiveBaseRole(user: SessionUser | null): BaseUserRole {
  if (!user) return "member";
  // The I-GYM coordinator leads the organisation: full (Core Admin) powers.
  if (isLeadCoordinator(user)) return "core_admin";
  return rawBaseRole(user);
}

export function roleBaseRank(base: string | null | undefined): number {
  if (base === "core_admin") return 3;
  if (base === "chapter_coordinator") return 2;
  if (base === "member") return 1;
  return 0;
}

/**
 * Whether `granted` would give the holder any capability the actor does not
 * themselves hold. `expenses` never counts: the template flag alone grants
 * nothing (the Expenses tab and finance APIs still require a per-portfolio
 * grant), so it cannot be used to escalate.
 */
export function capabilitiesExceedActor(
  actorCaps: FeatureMap,
  granted: Partial<Record<FeatureKey, boolean>>,
): boolean {
  for (const key of ALL_FEATURES) {
    if (key === "expenses") continue;
    if (granted[key] === true && !actorCaps[key]) return true;
  }
  return false;
}

/**
 * Anti-escalation ceiling for role/user management: a non-Core-Admin actor
 * may only create, edit, assign, or modify targets at or below their own
 * base role, and may only grant capabilities they themselves hold. Core
 * Admins are exempt.
 */
export function grantExceedsActor(
  actor: SessionUser | null,
  actorCaps: FeatureMap,
  targetBaseRole: string | null | undefined,
  granted: Partial<Record<FeatureKey, boolean>>,
): boolean {
  if (isCoreAdmin(actor)) return false;
  if (roleBaseRank(targetBaseRole) > roleBaseRank(getEffectiveBaseRole(actor))) return true;
  return capabilitiesExceedActor(actorCaps, granted);
}

export function parseFeatureOverrides(raw: unknown): FeatureOverrides {
  let obj: unknown = raw;
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return {};
    try {
      obj = JSON.parse(trimmed);
    } catch {
      return {};
    }
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return {};

  const out: FeatureOverrides = {};
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (ALLOWED_FEATURE_SET.has(k) && typeof v === "boolean") {
      out[k as FeatureKey] = v;
    }
  }
  return out;
}

export function buildFullRoleCapabilities(raw: unknown, fallbackBase: BaseUserRole = "member"): FeatureMap {
  const isBaseAdmin = fallbackBase === "core_admin";
  const isBaseCoord = fallbackBase === "chapter_coordinator";
  const parsed = parseFeatureOverrides(raw);
  return {
    events: parsed.events ?? (isBaseAdmin || isBaseCoord),
    cms: parsed.cms ?? (isBaseAdmin || isBaseCoord),
    tlm: parsed.tlm ?? true,
    media: parsed.media ?? (isBaseAdmin || isBaseCoord),
    configs: parsed.configs ?? isBaseAdmin,
    deploys: parsed.deploys ?? (isBaseAdmin || isBaseCoord),
    applications: parsed.applications ?? isBaseAdmin,
    expenses: parsed.expenses ?? true,
    roles: parsed.roles ?? isBaseAdmin,
    // Email Oracle: queueing human-authored event/broadcast mail is a trust
    // decision, so it defaults on only for Core Admins. A privileged role can
    // turn it on per-user/per-role in RBAC & Roles; approving stays Core-Admin
    // only (see canApproveEmail) until a dedicated approver capability exists.
    email: parsed.email ?? isBaseAdmin,
    profile: parsed.profile ?? true,
    links: parsed.links ?? (isBaseAdmin || isBaseCoord),
  };
}

export function isActiveUser(user: SessionUser | null): user is SessionUser {
  return Boolean(user && user.status === "active");
}

export function isCoreAdmin(user: SessionUser | null): boolean {
  return isActiveUser(user) && getEffectiveBaseRole(user) === "core_admin";
}

/**
 * Global media administrators: Core Admins plus holders of the seeded
 * `media_admin` role (migration 0021). Unlike chapter coordinators they are
 * not chapter-locked — they may upload/list/delete media in any scope.
 * Assigning the media_admin role itself is Core-Admin-only (see /api/users).
 */
export function isGlobalMediaAdmin(user: SessionUser | null): boolean {
  if (!isActiveUser(user)) return false;
  if (isCoreAdmin(user)) return true;
  return normalizeRoleSlug(user.role ?? "") === "media_admin";
}

export function resolveUserCapabilities(
  user: SessionUser | null,
  globalToggles: FeatureOverrides = {},
  hasFinancePortfolioGrant = false,
): FeatureMap {
  const empty: FeatureMap = {
    events: false,
    cms: false,
    tlm: false,
    media: false,
    configs: false,
    deploys: false,
    applications: false,
    expenses: false,
    roles: false,
    email: false,
    profile: false,
    links: false,
  };
  if (!isActiveUser(user)) return empty;

  const baseRole = getEffectiveBaseRole(user);
  const isAdmin = baseRole === "core_admin";
  const isCoord = baseRole === "chapter_coordinator";

  const caps: FeatureMap = {
    events: isAdmin || isCoord,
    cms: isAdmin || isCoord,
    tlm: true,
    media: isAdmin || isCoord,
    configs: isAdmin,
    deploys: isAdmin || (isCoord && Boolean(user.chapterCode)),
    applications: isAdmin,
    expenses: isAdmin || hasFinancePortfolioGrant,
    roles: isAdmin,
    email: isAdmin,
    profile: true,
    links: isAdmin || isCoord,
  };

  // Layer role-table capabilities (editable for all roles including system roles).
  // The I-GYM coordinator's row is the one-chapter coordinator template, which
  // would switch off admin features, so it is skipped for them.
  const roleCaps = isLeadCoordinator(user) ? {} : (user.roleCapabilities ?? {});
  for (const key of ALL_FEATURES) {
    const val = roleCaps[key];
    if (typeof val !== "boolean") continue;
    if (key === "expenses") {
      // Keep invisible Expenses tab gated on active portfolio grant unless core_admin
      if (!val) caps.expenses = false;
      continue;
    }
    if (key === "deploys" && isCoord && !isAdmin && val && !user.chapterCode) {
      continue;
    }
    caps[key] = val;
  }

  // Layer per-user surgical overrides
  const overrides = user.featureOverrides ?? {};
  for (const key of ALL_FEATURES) {
    // Prevent non-core_admin privilege escalation onto global Config & Flags unless role template granted it
    if (key === "configs" && !isAdmin && !roleCaps.configs) continue;
    const ov = overrides[key];
    if (typeof ov === "boolean") {
      caps[key] = ov;
    }
  }

  // Global feature kill switches
  for (const key of ALL_FEATURES) {
    // Keep configs available to Core Admins as control plane when restoring global toggles
    if (key === "configs" && isAdmin) continue;
    if (globalToggles[key] === false) {
      caps[key] = false;
    }
  }

  return caps;
}

export function hasFeatureAccess(
  user: SessionUser | null,
  feature: FeatureKey,
  globalToggles: FeatureOverrides = {},
  hasFinancePortfolioGrant = false,
): boolean {
  return resolveUserCapabilities(user, globalToggles, hasFinancePortfolioGrant)[feature];
}

export function canManageUsers(
  user: SessionUser | null,
  globalToggles: FeatureOverrides = {},
): boolean {
  if (!isActiveUser(user)) return false;
  if (user.capabilities) return Boolean(user.capabilities.roles);
  return hasFeatureAccess(user, "roles", globalToggles);
}

export function canManageConfigs(user: SessionUser | null): boolean {
  if (!isActiveUser(user)) return false;
  if (user.capabilities) return Boolean(user.capabilities.configs);
  return hasFeatureAccess(user, "configs");
}

export function canReadApplications(
  user: SessionUser | null,
  globalToggles: FeatureOverrides = {},
): boolean {
  return hasFeatureAccess(user, "applications", globalToggles);
}

/**
 * Email Oracle request gate: only users a privileged role has granted the
 * `email` capability may queue human-authored event/broadcast mail for
 * approval. Defaults off for everyone except Core Admins (see
 * buildFullRoleCapabilities), so a not-yet-trusted team member cannot even
 * queue a message until a Core Admin turns it on for them.
 */
export function canRequestEmail(user: SessionUser | null): boolean {
  if (!isActiveUser(user)) return false;
  if (user.capabilities) return Boolean(user.capabilities.email);
  return hasFeatureAccess(user, "email");
}

/**
 * Email Oracle approval gate. For now only Core Admins can see the global
 * Email Oracle view or approve/reject queued mail (self-approval included).
 * Isolated here so a future custom-role approver capability can be slotted
 * in without touching the email routes.
 */
export function canApproveEmail(user: SessionUser | null): boolean {
  return isCoreAdmin(user);
}

/**
 * Data scope across chapters. Core Admins see every chapter, and so does the
 * I-GYM-wide coordinator: a chapter_coordinator with no chapter assigned.
 * This only widens *which chapters' data* a coordinator works with; admin-only
 * powers (roles, configs, deploys, email approval) still require isCoreAdmin.
 */
export function hasAllChapterScope(user: SessionUser | null): boolean {
  if (!isActiveUser(user)) return false;
  const base = getEffectiveBaseRole(user);
  return base === "core_admin" || (base === "chapter_coordinator" && !user.chapterCode);
}

/** True when the user may work with this chapter's data (members, events, reviews…). */
export function coversChapter(user: SessionUser | null, chapterCode: string | null | undefined): boolean {
  if (!isActiveUser(user)) return false;
  if (hasAllChapterScope(user)) return true;
  if (getEffectiveBaseRole(user) !== "chapter_coordinator") return false;
  return Boolean(user.chapterCode && chapterCode && user.chapterCode.toLowerCase() === chapterCode.toLowerCase());
}

export function canManageEvent(user: SessionUser | null, eventChapterCode: string | null): boolean {
  if (!isActiveUser(user)) return false;
  const baseRole = getEffectiveBaseRole(user);
  if (baseRole === "core_admin") return true;
  if (baseRole === "chapter_coordinator") return coversChapter(user, eventChapterCode);
  return false;
}

export function canCreateEvent(user: SessionUser | null, targetChapterCode: string | null): boolean {
  if (!isActiveUser(user)) return false;
  const baseRole = getEffectiveBaseRole(user);
  if (baseRole === "core_admin") return true;
  if (baseRole === "chapter_coordinator") {
    // The I-GYM-wide coordinator may also create global (chapter-less) events.
    if (hasAllChapterScope(user)) return true;
    return coversChapter(user, targetChapterCode);
  }
  return false;
}

export function canDispatchDeploy(user: SessionUser | null, scope: "global" | "chapter" = "global"): boolean {
  if (!isActiveUser(user)) return false;
  const baseRole = getEffectiveBaseRole(user);
  if (baseRole === "core_admin") return true;
  return scope === "chapter" && baseRole === "chapter_coordinator" && Boolean(user.chapterCode);
}
