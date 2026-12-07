import type {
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
  "profile",
];

const ALLOWED_FEATURE_SET = new Set<string>(ALL_FEATURES);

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

export function isActiveUser(user: SessionUser | null): user is SessionUser {
  return Boolean(user && user.status === "active");
}

export function isCoreAdmin(user: SessionUser | null): boolean {
  return isActiveUser(user) && user.role === "core_admin";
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
    profile: false,
  };
  if (!isActiveUser(user)) return empty;

  const isCoord = user.role === "chapter_coordinator";
  const isAdmin = user.role === "core_admin";

  const caps: FeatureMap = {
    events: isAdmin || isCoord,
    cms: isAdmin || isCoord,
    tlm: true,
    media: isAdmin || isCoord,
    configs: isAdmin,
    deploys: isAdmin || (isCoord && Boolean(user.chapterCode)),
    applications: isAdmin,
    expenses: isAdmin || hasFinancePortfolioGrant,
    profile: true,
  };

  const overrides = user.featureOverrides ?? {};
  for (const key of ALL_FEATURES) {
    // Prevent non-core_admin privilege escalation onto global Config & Flags
    if (key === "configs" && !isAdmin) continue;
    const ov = overrides[key];
    if (typeof ov === "boolean") {
      caps[key] = ov;
    }
  }

  for (const key of ALL_FEATURES) {
    // Keep configs available to Core Admins as the control plane for re-enabling global toggles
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

export function canManageUsers(user: SessionUser | null): boolean {
  return isCoreAdmin(user);
}

export function canManageConfigs(user: SessionUser | null): boolean {
  return isCoreAdmin(user);
}

export function canReadApplications(
  user: SessionUser | null,
  globalToggles: FeatureOverrides = {},
): boolean {
  return hasFeatureAccess(user, "applications", globalToggles);
}

export function canManageEvent(user: SessionUser | null, eventChapterCode: string | null): boolean {
  if (!isActiveUser(user)) return false;
  if (user.role === "core_admin") return true;
  if (user.role === "chapter_coordinator") {
    return Boolean(
      user.chapterCode &&
      eventChapterCode &&
      user.chapterCode.toLowerCase() === eventChapterCode.toLowerCase(),
    );
  }
  return false;
}

export function canCreateEvent(user: SessionUser | null, targetChapterCode: string | null): boolean {
  if (!isActiveUser(user)) return false;
  if (user.role === "core_admin") return true;
  if (user.role === "chapter_coordinator") {
    return Boolean(
      user.chapterCode &&
      targetChapterCode &&
      user.chapterCode.toLowerCase() === targetChapterCode.toLowerCase(),
    );
  }
  return false;
}

export function canDispatchDeploy(user: SessionUser | null, scope: "global" | "chapter" = "global"): boolean {
  if (!isActiveUser(user)) return false;
  if (user.role === "core_admin") return true;
  return scope === "chapter" && user.role === "chapter_coordinator" && Boolean(user.chapterCode);
}
