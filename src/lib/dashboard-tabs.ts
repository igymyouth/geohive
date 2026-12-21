import { getEffectiveBaseRole, isCoreAdmin } from "./rbac";
import type { FeatureMap, SessionUser } from "./types";

// Dashboard tab visibility rules, extracted from DashboardApp so they can
// be unit-tested without rendering. Behavior is intentionally identical to
// the inline logic it replaced.

export type DashboardTabKey =
  | "overview"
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
    // Reviews first: it is what coordinators act on most.
    ...(caps.cms ? ([["reviews", "Reviews"]] as Array<[DashboardTabKey, string]>) : []),
    ...(caps.cms ? ([["chapters", "Chapter & members"]] as Array<[DashboardTabKey, string]>) : []),
    ...(caps.events ? ([["events", "Events"]] as Array<[DashboardTabKey, string]>) : []),
    ...(caps.cms ? ([["geomaps", "Geo maps"]] as Array<[DashboardTabKey, string]>) : []),
    ...(caps.links ? ([["links", "Short links & QR"]] as Array<[DashboardTabKey, string]>) : []),
    ...(caps.tlm && manageAny ? ([["tlm", "Learning materials"]] as Array<[DashboardTabKey, string]>) : []),
    ...(caps.media ? ([["media", "Photos & files"]] as Array<[DashboardTabKey, string]>) : []),
    ...(caps.expenses ? ([["expenses", "Expenses & budgets"]] as Array<[DashboardTabKey, string]>) : []),
    ...(caps.deploys ? ([["deploys", "Publish website"]] as Array<[DashboardTabKey, string]>) : []),
    ...(caps.applications ? ([["igymweb", "Applications & history"]] as Array<[DashboardTabKey, string]>) : []),
    ...(caps.configs ? ([["configs", "Settings"]] as Array<[DashboardTabKey, string]>) : []),
    ...(caps.roles ? ([["users", "People & roles"]] as Array<[DashboardTabKey, string]>) : []),
    // Email Oracle is Core-Admin-only for now (see canApproveEmail in rbac.ts);
    // the underlying APIs enforce the same gate regardless of tab visibility.
    ...(isCoreAdmin(user) ? ([["emails", "Emails to approve"]] as Array<[DashboardTabKey, string]>) : []),
    ...(caps.profile ? ([["profile", "My page"]] as Array<[DashboardTabKey, string]>) : []),
    ...(caps.profile ? ([["outreach", "My outreach"]] as Array<[DashboardTabKey, string]>) : []),
  ];
}

// Presentation metadata for the dashboard's sheet-index sidebar. Grouping
// only changes how tabs are laid out; visibility stays in visibleTabsForUser.
export type DashboardTabGroup = "start" | "mine" | "chapter" | "content" | "admin";

export const TAB_GROUP_LABELS: Record<DashboardTabGroup, string> = {
  start: "Start",
  mine: "Your work",
  chapter: "Chapter",
  content: "Content & media",
  admin: "Administration",
};

export interface TabMeta {
  group: DashboardTabGroup;
  /** One line under the section title. */
  blurb: string;
  /** "How this works": a few short, plain steps shown under the title. */
  steps: string[];
}

export const TAB_META: Record<DashboardTabKey, TabMeta> = {
  overview: {
    group: "start",
    blurb: "What needs you today, your numbers at a glance, and shortcuts to common jobs.",
    steps: [
      "Needs your attention lists everything waiting for you; press Open to go straight to it.",
      "The numbers at the top are clickable and open that section.",
      "Everything else is in the menu on the left (on phones, the row at the top).",
    ],
  },
  profile: {
    group: "mine",
    blurb: "Your public page on i-gymyouth.org: name, photo, bio, interests and links.",
    steps: [
      "Add your name as you'd like it shown, a photo, your school or university, and one line about you. The rest is optional.",
      "Tick the box and press Send for review; your coordinator checks it, then it goes live. (Coordinators see Save changes.)",
      "Use View my page to see how it looks.",
    ],
  },
  outreach: {
    group: "mine",
    blurb: "Plan outreach, get it approved, then share how it went with photos.",
    steps: [
      "Press + Plan an outreach, say what you will do, where and when, then Send for approval.",
      "Once approved, it shows as \"Coming up\" on the website (title, date and town only).",
      "After the event, open Story & photos: write a summary and paragraphs, add up to 24 photos with captions, and pick a cover.",
      "Check Preview to see exactly how it will look, then Send for publishing. Your coordinator publishes it with your name.",
    ],
  },
  reviews: {
    group: "chapter",
    blurb: "Everything waiting for your decision: people asking to join, page edits and outreach.",
    steps: [
      "Access requests: check the person, pick which member entry is theirs, then Approve or Decline.",
      "Page edits: compare Live now with Proposed, then Approve & publish or Return with a note.",
      "Outreach: approve plans before the event; after it, read the report and press Publish as story.",
      "To send something back, write a short note first so the person knows what to change.",
    ],
  },
  chapters: {
    group: "chapter",
    blurb: "Your chapter's member list, chapter page and outreach stories.",
    steps: [
      "Member Sheet: add or edit the people in each chapter, and choose who is shown on the website.",
      "Link account connects someone's sign-in to their entry, so they can edit their page and plan outreach.",
      "Chapters and Outreach & Past Events hold the text and photos on each chapter's public page.",
    ],
  },
  events: {
    group: "chapter",
    blurb: "Schedule events and manage who has registered.",
    steps: [
      "Create an event with its date, place and number of seats.",
      "Open an event to see who registered, check people in, or move people off the waitlist.",
      "Emails you write to attendees wait for a Core Admin to approve them before they are sent.",
    ],
  },
  geomaps: {
    group: "chapter",
    blurb: "The geological site maps shown on chapter pages.",
    steps: [
      "Pick a chapter to see its map.",
      "Add a site with its name, location and a short description; it appears on that chapter's page.",
    ],
  },
  tlm: {
    group: "chapter",
    blurb: "Teaching and learning materials, modules and quizzes.",
    steps: [
      "Create a collection (a module), then add materials to it.",
      "Choose who can open it: everyone, people with an event pass, or particular roles.",
    ],
  },
  media: {
    group: "content",
    blurb: "Upload and organise photos and files in GeoHive storage.",
    steps: [
      "Upload a photo or file and choose Public (can be shown on the website) or Private.",
      "Copy a file's link to use it on a page. Keep photos small (under about 350 KB) so pages load fast.",
    ],
  },
  links: {
    group: "content",
    blurb: "Short links, link pages and QR codes.",
    steps: [
      "Create a short link (for example geohive.i-gymyouth.org/s/join) that points to any web address.",
      "Make a QR code for any link to print on posters or slides.",
    ],
  },
  igymweb: {
    group: "admin",
    blurb: "Get Involved applications and the history of changes.",
    steps: [
      "See the applications sent from the Get Involved form on i-gymyouth.org.",
      "The history lists who changed what, and when.",
    ],
  },
  expenses: {
    group: "admin",
    blurb: "Budgets, expenses and receipts.",
    steps: [
      "Add an expense with its amount, who is responsible for it and a photo of the receipt.",
      "Budgets show what has been spent against what was planned.",
    ],
  },
  deploys: {
    group: "admin",
    blurb: "Publish website updates and watch them go live.",
    steps: [
      "Most changes reach the website by themselves within a few minutes.",
      "Use this when a change needs a full rebuild of i-gymyouth.org, then watch it finish below.",
    ],
  },
  configs: {
    group: "admin",
    blurb: "Site settings and switches for whole features.",
    steps: [
      "Each setting is a named value used by GeoHive or the public website.",
      "Change one only if you know what it does: it takes effect straight away.",
    ],
  },
  users: {
    group: "admin",
    blurb: "Who can sign in to GeoHive, and what each person can do.",
    steps: [
      "Invite someone by email and choose their role and chapter; they get an email with a sign-in link.",
      "Roles: I-GYM Coordinator (leads I-GYM; everything, set by leaving the chapter blank), Core Admin (the technical team; everything), Chapter Coordinator (one chapter), Member (own page and outreach).",
      "Change a person's role or suspend them at any time; it applies on their next click.",
    ],
  },
  emails: {
    group: "admin",
    blurb: "Emails written by coordinators wait here until you approve them.",
    steps: [
      "Open an email to preview it, then Approve to send it or Reject to stop it.",
      "Automatic emails (like registration confirmations) are sent straight away and are listed for reference.",
    ],
  },
};

/** The Overview tab is always first, followed by the tabs this person can see. */
export function dashboardTabsWithOverview(
  tabs: Array<[DashboardTabKey, string]>,
): Array<[DashboardTabKey, string]> {
  return [["overview", "Overview"], ...tabs];
}

/** Visible tabs grouped for the sidebar, keeping visibleTabsForUser order. */
export function groupDashboardTabs(
  tabs: Array<[DashboardTabKey, string]>,
): Array<{ group: DashboardTabGroup; label: string; tabs: Array<[DashboardTabKey, string]> }> {
  const order: DashboardTabGroup[] = ["start", "mine", "chapter", "content", "admin"];
  return order
    .map((group) => ({ group, label: TAB_GROUP_LABELS[group], tabs: tabs.filter(([k]) => TAB_META[k].group === group) }))
    .filter((g) => g.tabs.length > 0);
}
