export type UserRole = "core_admin" | "chapter_coordinator" | "member";
export type UserStatus = "active" | "invited" | "suspended";

export interface DbUser {
  id: string;
  email: string;
  display_name: string;
  role: UserRole;
  chapter_code: string | null;
  status: UserStatus;
  firebase_uid: string | null;
  auth_providers: string;
  created_at: string;
  updated_at: string;
}

export interface SessionUser {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  chapterCode: string | null;
  status: UserStatus;
}

export type EventType = "flagship" | "workshop" | "outreach" | "webinar" | "fieldtrip";
export type RegistrationMode = "open" | "approval" | "closed" | "external";

export interface EventRecord {
  id: string;
  slug: string;
  title: string;
  summary: string;
  description_md: string;
  event_type: EventType;
  chapter_code: string | null;
  location_text: string;
  is_virtual: number;
  starts_at: string;
  ends_at: string | null;
  timezone: string;
  registration_mode: RegistrationMode;
  external_url: string | null;
  capacity: number | null;
  registered_count: number;
  published: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface RegistrationRecord {
  id: string;
  event_id: string;
  full_name: string;
  email: string;
  country_or_city: string;
  affiliation: string;
  notes: string;
  status: "confirmed" | "waitlisted" | "pending" | "cancelled" | "checked_in";
  ticket_code: string;
  email_delivery_status: "pending" | "sent" | "failed";
  email_provider_used: string | null;
  created_at: string;
  updated_at: string;
}

export interface CmsConfigRecord {
  key: string;
  scope: "global" | "igymweb" | "geohive";
  value_json: string;
  description: string;
  version: number;
  updated_by: string | null;
  updated_at: string;
}

export interface DeployJobRecord {
  id: string;
  target_repo: string;
  workflow_file: string;
  target_branch: string;
  summary: string;
  payload_json: string;
  initiated_by_id: string;
  initiated_by_name: string;
  initiated_by_email: string;
  initiated_by_role: string;
  status: "queued" | "dispatched" | "running" | "succeeded" | "failed";
  github_run_id: string | null;
  commit_sha: string | null;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

export interface GeoHiveEnv {
  DB: D1Database;
  PUBLIC_TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  TICKET_SIGNING_SECRET?: string;
  EMAIL_PROVIDER?: string;
  EMAIL_FROM_NAME?: string;
  EMAIL_FROM_ADDRESS?: string;
  EMAIL_REPLY_TO?: string;
  GMAIL_CLIENT_ID?: string;
  GMAIL_CLIENT_SECRET?: string;
  GMAIL_REFRESH_TOKEN?: string;
  GMAIL_SENDER_ADDRESS?: string;
  BREVO_API_KEY?: string;
  RESEND_API_KEY?: string;
  GITHUB_OWNER?: string;
  GITHUB_REPO?: string;
  GITHUB_DEFAULT_BRANCH?: string;
  GITHUB_DEPLOY_WORKFLOW?: string;
  GITHUB_TOKEN?: string;
  FIREBASE_AUTH_PROJECT_ID?: string;
  FIREBASE_SERVICE_ACCOUNT?: string;
  BOOTSTRAP_ADMIN_EMAILS?: string;
}
