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

// Presentation metadata for the dashboard's sheet-index sidebar. Grouping
// only changes how tabs are laid out; visibility stays in visibleTabsForUser.
export type DashboardTabGroup = "mine" | "chapter" | "content" | "admin";

export const TAB_GROUP_LABELS: Record<DashboardTabGroup, string> = {
  mine: "Your work",
  chapter: "Chapter",
  content: "Content & media",
  admin: "Administration",
};

export const TAB_META: Record<DashboardTabKey, { group: DashboardTabGroup; blurb: string }> = {
  profile: { group: "mine", blurb: "Your public page on i-gymyouth.org: photo, bio, interests and links." },
  outreach: { group: "mine", blurb: "Plan outreach, get it approved, then share how it went with photos." },
  reviews: { group: "chapter", blurb: "Access requests, page edits and outreach waiting for your decision." },
  chapters: { group: "chapter", blurb: "Your chapter's member sheet, chapter pages and stories." },
  events: { group: "chapter", blurb: "Schedule events and manage who has registered." },
  geomaps: { group: "chapter", blurb: "The geological site maps shown on chapter pages." },
  tlm: { group: "chapter", blurb: "Teaching and learning materials, modules and quizzes." },
  media: { group: "content", blurb: "Upload and organise photos and files in GeoHive storage." },
  links: { group: "content", blurb: "Short links, link pages and QR codes." },
  igymweb: { group: "admin", blurb: "Get Involved applications and the audit trail." },
  expenses: { group: "admin", blurb: "Budgets, expenses and receipts." },
  deploys: { group: "admin", blurb: "Publish website updates and watch deploy jobs." },
  configs: { group: "admin", blurb: "Site configuration and feature flags." },
  users: { group: "admin", blurb: "People, roles and what each role can use." },
  emails: { group: "admin", blurb: "Approve queued emails before they are sent." },
};

/** Visible tabs grouped for the sidebar, keeping visibleTabsForUser order. */
export function groupDashboardTabs(
  tabs: Array<[DashboardTabKey, string]>,
): Array<{ group: DashboardTabGroup; label: string; tabs: Array<[DashboardTabKey, string]> }> {
  const order: DashboardTabGroup[] = ["mine", "chapter", "content", "admin"];
  return order
    .map((group) => ({ group, label: TAB_GROUP_LABELS[group], tabs: tabs.filter(([k]) => TAB_META[k].group === group) }))
    .filter((g) => g.tabs.length > 0);
}
