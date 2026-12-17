import { getEffectiveBaseRole, isCoreAdmin } from "./rbac";
import type { FeatureMap, SessionUser } from "./types";

// Dashboard tab visibility rules, extracted from DashboardApp so they can
// be unit-tested without rendering. Behavior is intentionally identical to
// the inline logic it replaced.

export type DashboardTabKey =
  | "events"
  | "chapters"
  | "geomaps"
  | "links"
  | "tlm"
  | "media"
  | "expenses"
  | "profile"
  | "outreach"
  | "reviews"
  | "configs"
  | "deploys"
  | "users"
  | "emails"
  | "igymweb";

export function canManageAnyEvent(user: SessionUser, caps: FeatureMap): boolean {
  return (
    isCoreAdmin(user) ||
    getEffectiveBaseRole(user) === "chapter_coordinator" ||
    Boolean(caps.events || caps.cms || caps.media)
  );
}

export function visibleTabsForUser(
  user: SessionUser,
  caps: FeatureMap,
): Array<[DashboardTabKey, string]> {
  const manageAny = canManageAnyEvent(user, caps);
  return [
    ...(caps.events ? ([["events", "Events & Registration"]] as Array<[DashboardTabKey, string]>) : []),
    ...(caps.cms ? ([["chapters", "Members Sheet & CMS"]] as Array<[DashboardTabKey, string]>) : []),
    ...(caps.cms ? ([["reviews", "Leader Reviews"]] as Array<[DashboardTabKey, string]>) : []),
    ...(caps.cms ? ([["geomaps", "Geo Maps"]] as Array<[DashboardTabKey, string]>) : []),
    ...(caps.links ? ([["links", "GeoLinks & QR"]] as Array<[DashboardTabKey, string]>) : []),
    ...(caps.tlm && manageAny ? ([["tlm", "TLM / LMS"]] as Array<[DashboardTabKey, string]>) : []),
    ...(caps.media ? ([["media", "Media & B2"]] as Array<[DashboardTabKey, string]>) : []),
    ...(caps.expenses ? ([["expenses", "Expenses & Budgets"]] as Array<[DashboardTabKey, string]>) : []),
    ...(caps.deploys ? ([["deploys", "Deploys"]] as Array<[DashboardTabKey, string]>) : []),
    ...(caps.applications ? ([["igymweb", "Applications & Audit"]] as Array<[DashboardTabKey, string]>) : []),
    ...(caps.configs ? ([["configs", "Config & Flags"]] as Array<[DashboardTabKey, string]>) : []),
    ...(caps.roles ? ([["users", "RBAC & Roles"]] as Array<[DashboardTabKey, string]>) : []),
    // Email Oracle is Core-Admin-only for now (see canApproveEmail in rbac.ts);
    // the underlying APIs enforce the same gate regardless of tab visibility.
    ...(isCoreAdmin(user) ? ([["emails", "Email Oracle"]] as Array<[DashboardTabKey, string]>) : []),
    ...(caps.profile ? ([["profile", "My Personal Page"]] as Array<[DashboardTabKey, string]>) : []),
    ...(caps.profile ? ([["outreach", "My Outreach"]] as Array<[DashboardTabKey, string]>) : []),
  ];
}
