// Turns the server's short technical error messages into everyday words before
// they are shown in the dashboard banner. The API keeps its exact messages
// (tests and API clients rely on them); only what people read changes.
// Messages that are already plain pass through untouched.

const EXACT: Record<string, string> = {
  unauthorized: "Your sign-in has run out. Please sign in again.",
  forbidden: "You don't have permission to do this. Ask your chapter coordinator or a Core Admin if you think you should.",
  "forbidden for this chapter": "You can only change things for your own chapter.",
  "forbidden for another chapter": "You can only change things for your own chapter.",
  "forbidden: core admin required": "Only Core Admins can do this.",
  "core admin required": "Only Core Admins can do this.",
  "invalid chapter code": "That chapter wasn't recognised. Pick a chapter from the list.",
  "backblaze b2 is not configured": "Photo and file storage isn't set up right now. Please tell a Core Admin.",
  "storage upload failed": "The upload didn't go through. Try again, or use a smaller file.",
  "valid iso start date/time is required": "Please pick a start date and time.",
  "valid iso end date/time is required": "Please pick an end date and time.",
  "failed to fetch": "Couldn't reach GeoHive. Check your internet connection and try again.",
  "networkerror when attempting to fetch resource": "Couldn't reach GeoHive. Check your internet connection and try again.",
  "load failed": "Couldn't reach GeoHive. Check your internet connection and try again.",
};

/** Plain names for the capability keys used in "access is disabled" errors. */
const FEATURE_NAMES: Record<string, string> = {
  events: "Events",
  cms: "Chapter & members",
  links: "Short links & QR",
  tlm: "Learning materials",
  media: "Photos & files",
  configs: "Settings",
  deploys: "Publish website",
  applications: "Applications",
  expenses: "Expenses & budgets",
  roles: "People & roles",
  email: "sending emails",
  profile: "My page",
};

export function friendlyMessage(text: string): string {
  const raw = (text || "").trim();
  if (!raw) return "Something went wrong. Please try again.";
  const key = raw.replace(/[.!]+$/, "").toLowerCase();
  if (EXACT[key]) return EXACT[key];

  const feature = raw.match(/^Forbidden: "([a-z]+)" access is disabled for your account\.?$/);
  if (feature) {
    const name = FEATURE_NAMES[feature[1]] || feature[1];
    return `Your account can't use ${name}. Ask a Core Admin if you need it.`;
  }
  if (/^Forbidden: Email Oracle/i.test(raw)) return "Only Core Admins can see and approve queued emails.";
  if (/^Forbidden: Core Admin required/i.test(raw)) return "Only Core Admins can do this.";

  // Field-name errors such as "userId is required." or "budgetMinor must be a
  // finite number." name code identifiers nobody outside the code knows.
  if (/^[a-z]+[A-Z][A-Za-z]*\b.*\b(is required|must be)\b/.test(raw)) {
    return "Something in the form is missing or not filled in correctly. Please check it and try again.";
  }
  return raw;
}
