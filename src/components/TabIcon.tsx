import type { DashboardTabKey } from "../lib/dashboard-tabs";

// Simple 24px line icons for the dashboard index. Decorative only.
const PATHS: Record<DashboardTabKey, string> = {
  overview: "M4 4h7v7H4zM13 4h7v4h-7zM13 10h7v10h-7zM4 13h7v7H4z",
  profile: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 20c1.5-3.5 4.5-5 8-5s6.5 1.5 8 5",
  outreach: "M4 10v4h3l6 4V6L7 10H4zM16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11",
  reviews: "M9 12l2 2 4-4M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z",
  chapters: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM3 20c1-3 3.3-4.5 6-4.5s5 1.5 6 4.5M16 4.5a3.5 3.5 0 0 1 0 6.5M18 15.5c1.4.7 2.4 2.2 3 4.5",
  events: "M4 6h16v14H4zM4 10h16M8 3v5M16 3v5",
  geomaps: "M12 21s-6-5.5-6-11a6 6 0 1 1 12 0c0 5.5-6 11-6 11zM12 12a2 2 0 1 0 0-4 2 2 0 0 0 0 4z",
  tlm: "M4 5c3-1 5.5-1 8 1 2.5-2 5-2 8-1v14c-3-1-5.5-1-8 1-2.5-2-5-2-8-1zM12 6v14",
  links: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  media: "M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5M15.5 9.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z",
  expenses: "M4 7h16v12H4zM4 7l2-3h12l2 3M15 13h2",
  deploys: "M12 16V4M7 9l5-5 5 5M5 20h14",
  igymweb: "M4 13l2-8h12l2 8v6H4zM4 13h5l1 2h4l1-2h5",
  configs: "M5 6h14M5 12h14M5 18h14M9 4v4M15 10v4M8 16v4",
  users: "M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6zM9.5 12l2 2 3.5-3.5",
  emails: "M4 6h16v12H4zM4 7l8 6 8-6",
};

export default function TabIcon({ tab }: { tab: DashboardTabKey }) {
  return (
    <svg className="tab-icon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
      <path d={PATHS[tab]} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
