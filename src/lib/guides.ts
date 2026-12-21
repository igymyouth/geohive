import type { DashboardTabKey } from "./dashboard-tabs";

// Plain-language "Start here" guides shown at the top of the dashboard, one per
// base role. Steps that point at a tab the person cannot see are dropped, so a
// Media Admin (base role member) or a coordinator without events still gets an
// accurate list. Presentation only: access is decided by rbac.ts.

export type GuideRole = "core_admin" | "chapter_coordinator" | "member";

export interface GuideStep {
  title: string;
  text: string;
  /** Dashboard tab the step's button opens. */
  tab?: DashboardTabKey;
}

export interface RoleGuide {
  heading: string;
  intro: string;
  steps: GuideStep[];
}

export const ROLE_GUIDES: Record<GuideRole, RoleGuide> = {
  member: {
    heading: "Start here",
    intro: "You are a youth leader. Here is what you can do in GeoHive:",
    steps: [
      {
        title: "Fill in your page",
        text: "Add your name as you'd like it shown, a photo, a short bio and your interests. Your coordinator checks it, then it appears on i-gymyouth.org.",
        tab: "profile",
      },
      {
        title: "Plan an outreach",
        text: "Say what you would like to do, where and when, and send it to your coordinator. Once approved it shows as \"Coming up\" on the website.",
        tab: "outreach",
      },
      {
        title: "Share how it went",
        text: "After the event, write a few lines and add photos. Your coordinator publishes it as a story with your name on it.",
        tab: "outreach",
      },
      {
        title: "Add photos and files",
        text: "Upload photos for the website and copy their links.",
        tab: "media",
      },
    ],
  },
  chapter_coordinator: {
    heading: "Start here",
    intro: "You coordinate I-GYM's chapters. Here is what needs you:",
    steps: [
      {
        title: "Check Reviews",
        text: "People asking to join, page edits and outreach plans and reports all wait here until you approve them or send them back with a note.",
        tab: "reviews",
      },
      {
        title: "Keep your member list up to date",
        text: "Add the people in each chapter. Use Link account so a person can sign in, edit their page and plan outreach.",
        tab: "chapters",
      },
      {
        title: "Run events",
        text: "Create events, see who registered and check people in on the day.",
        tab: "events",
      },
      {
        title: "Your own page and outreach",
        text: "You have a page and can plan outreach too. Your changes go live straight away.",
        tab: "profile",
      },
    ],
  },
  core_admin: {
    heading: "Start here",
    intro: "You are a Core Admin, so you can see and change everything. The jobs that come up most:",
    steps: [
      {
        title: "Let people in",
        text: "Invite someone by email and choose their role and chapter. Approve or decline people who asked to join in Reviews.",
        tab: "users",
      },
      {
        title: "Check Reviews",
        text: "Join requests, page edits and outreach from every chapter wait here for a decision.",
        tab: "reviews",
      },
      {
        title: "Approve emails",
        text: "Emails written by coordinators are only sent after you approve them.",
        tab: "emails",
      },
      {
        title: "Chapters and members",
        text: "Edit any chapter's members, page and stories.",
        tab: "chapters",
      },
    ],
  },
};

/** The guide for a base role, keeping only steps whose tab is visible. */
export function guideForRole(role: string, visibleTabs: DashboardTabKey[], opts: { lead?: boolean } = {}): RoleGuide {
  const key: GuideRole =
    role === "core_admin" || role === "chapter_coordinator" ? role : "member";
  const base = ROLE_GUIDES[key];
  // The I-GYM coordinator has Core Admin powers but is greeted as the leader.
  const guide = opts.lead
    ? { ...ROLE_GUIDES.core_admin, intro: "You lead I-GYM as its coordinator, so you can see and change everything. What needs you most:", steps: [ROLE_GUIDES.core_admin.steps[1], ROLE_GUIDES.core_admin.steps[0], ROLE_GUIDES.core_admin.steps[2], ROLE_GUIDES.core_admin.steps[3]] }
    : base;
  return {
    ...guide,
    steps: guide.steps.filter((s) => !s.tab || visibleTabs.includes(s.tab)),
  };
}
