import type { DashboardTabKey } from "./dashboard-tabs";

// Builds the dashboard Overview from data the existing APIs already return.
// Pure functions so the wording and counts can be unit-tested.

export interface OverviewPlan {
  id: string;
  title: string;
  status: string;
  startsOn: string;
  leaderName?: string;
  reviewNote?: string;
}

export interface OverviewEvent {
  title: string;
  starts_at: string;
  published: number;
  registered_count: number;
  capacity: number | null;
  chapter_code: string | null;
}

export interface OverviewInput {
  today: string; // YYYY-MM-DD
  accessRequests?: number | null;
  pageEdits?: number | null;
  reviewPlans?: OverviewPlan[] | null;
  myPlans?: OverviewPlan[] | null;
  myPagePending?: boolean | null;
  myPageReturnedNote?: string | null;
  myPageLinked?: boolean | null;
  events?: OverviewEvent[] | null;
  queuedEmails?: number | null;
}

export interface AttentionItem {
  tone: "action" | "info" | "done";
  text: string;
  tab: DashboardTabKey;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function daysUntil(today: string, date: string): number {
  const a = Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1, +today.slice(8, 10));
  const b = Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10));
  return Math.round((b - a) / 86400000);
}

export function whenLabel(today: string, date: string): string {
  const d = daysUntil(today, date);
  if (d === 0) return "today";
  if (d === 1) return "tomorrow";
  if (d > 1 && d < 7) return `in ${d} days`;
  return `on ${new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}`;
}

/** Things waiting for this person, most urgent first. */
export function attentionItems(input: OverviewInput): AttentionItem[] {
  const items: AttentionItem[] = [];
  const reviewPlans = input.reviewPlans || [];
  const plansToApprove = reviewPlans.filter((p) => p.status === "submitted").length;
  const reportsToPublish = reviewPlans.filter((p) => p.status === "report_submitted").length;

  if (input.accessRequests) {
    items.push({ tone: "action", tab: "reviews", text: `${plural(input.accessRequests, "person is", "people are")} asking to join` });
  }
  if (input.pageEdits) {
    items.push({ tone: "action", tab: "reviews", text: `${plural(input.pageEdits, "page edit", "page edits")} to review` });
  }
  if (plansToApprove) {
    items.push({ tone: "action", tab: "reviews", text: `${plural(plansToApprove, "outreach plan", "outreach plans")} to approve` });
  }
  if (reportsToPublish) {
    items.push({ tone: "action", tab: "reviews", text: `${plural(reportsToPublish, "outreach report", "outreach reports")} ready to publish` });
  }
  if (input.queuedEmails) {
    items.push({ tone: "action", tab: "emails", text: `${plural(input.queuedEmails, "email is", "emails are")} waiting for your approval` });
  }

  const mine = input.myPlans || [];
  for (const p of mine.filter((x) => x.status === "changes_requested")) {
    items.push({ tone: "action", tab: "outreach", text: `"${p.title}" came back with a note from your coordinator` });
  }
  if (input.myPageReturnedNote) {
    items.push({ tone: "action", tab: "profile", text: "Your page edits came back with a note from your coordinator" });
  }
  for (const p of mine.filter((x) => x.status === "approved")) {
    const d = daysUntil(input.today, p.startsOn);
    if (d < 0) {
      items.push({ tone: "action", tab: "outreach", text: `"${p.title}" has happened: add your report and photos` });
    } else {
      items.push({ tone: "info", tab: "outreach", text: `"${p.title}" is approved and happens ${whenLabel(input.today, p.startsOn)}` });
    }
  }
  for (const p of mine.filter((x) => x.status === "submitted" || x.status === "report_submitted")) {
    items.push({
      tone: "info",
      tab: "outreach",
      text: `"${p.title}" is waiting for your coordinator${p.status === "report_submitted" ? " to publish" : ""}`,
    });
  }
  if (input.myPagePending) {
    items.push({ tone: "info", tab: "profile", text: "Your page edits are waiting for your coordinator" });
  }
  if (input.myPageLinked === false) {
    items.push({ tone: "info", tab: "profile", text: "Ask your coordinator to link your account so you can edit your page" });
  }

  const order = { action: 0, info: 1, done: 2 } as const;
  return items.sort((a, b) => order[a.tone] - order[b.tone]);
}

export interface OverviewStat {
  label: string;
  value: string;
  hint: string;
  tab: DashboardTabKey;
}

export function overviewStats(input: OverviewInput, visible: DashboardTabKey[]): OverviewStat[] {
  const stats: OverviewStat[] = [];
  const reviewPlans = input.reviewPlans || [];
  if (visible.includes("reviews")) {
    const waiting =
      (input.accessRequests || 0) +
      (input.pageEdits || 0) +
      reviewPlans.filter((p) => p.status === "submitted" || p.status === "report_submitted").length;
    stats.push({ label: "Waiting for review", value: String(waiting), hint: waiting ? "Open Reviews" : "All caught up", tab: "reviews" });
  }
  if (visible.includes("events") && input.events) {
    const upcoming = input.events.filter((e) => e.starts_at.slice(0, 10) >= input.today && e.published === 1);
    const registered = upcoming.reduce((n, e) => n + (e.registered_count || 0), 0);
    stats.push({
      label: "Upcoming events",
      value: String(upcoming.length),
      hint: `${plural(registered, "registration", "registrations")}`,
      tab: "events",
    });
  }
  if (visible.includes("outreach") && input.myPlans) {
    const active = input.myPlans.filter((p) => !["published", "cancelled"].includes(p.status)).length;
    const published = input.myPlans.filter((p) => p.status === "published").length;
    stats.push({
      label: "My outreach",
      value: String(active),
      hint: published ? `${plural(published, "story", "stories")} published` : "in progress",
      tab: "outreach",
    });
  }
  if (visible.includes("emails") && typeof input.queuedEmails === "number") {
    stats.push({ label: "Emails to approve", value: String(input.queuedEmails), hint: "queued by coordinators", tab: "emails" });
  }
  return stats;
}

/** Shortcuts shown on the Overview, only for tabs the person can open. */
export function quickActions(visible: DashboardTabKey[]): Array<{ label: string; tab: DashboardTabKey }> {
  const all: Array<{ label: string; tab: DashboardTabKey }> = [
    { label: "Plan an outreach", tab: "outreach" },
    { label: "Edit my page", tab: "profile" },
    { label: "Review requests", tab: "reviews" },
    { label: "Create an event", tab: "events" },
    { label: "Add a member", tab: "chapters" },
    { label: "Invite someone", tab: "users" },
    { label: "Upload photos", tab: "media" },
  ];
  return all.filter((a) => visible.includes(a.tab));
}
