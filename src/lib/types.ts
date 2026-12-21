export type BaseUserRole = "core_admin" | "chapter_coordinator" | "member";
export type UserRole = string;
export type UserStatus = "active" | "invited" | "suspended";

export type FeatureKey =
  | "events"
  | "cms"
  | "tlm"
  | "media"
  | "configs"
  | "deploys"
  | "applications"
  | "expenses"
  | "roles"
  | "email"
  | "profile"
  | "links";

export type FeatureMap = Record<FeatureKey, boolean>;
export type FeatureOverrides = Partial<Record<FeatureKey, boolean>>;

export interface RbacRoleRecord {
  slug: string;
  name: string;
  description: string;
  base_role: BaseUserRole;
  capabilities_json: string;
  is_system: number;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface DbUser {
  id: string;
  email: string;
  display_name: string;
  role: UserRole;
  chapter_code: string | null;
  status: UserStatus;
  firebase_uid: string | null;
  auth_providers: string;
  feature_overrides_json?: string;
  created_at: string;
  updated_at: string;
}

export interface SessionUser {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  baseRole?: BaseUserRole;
  roleName?: string;
  roleCapabilities?: FeatureOverrides;
  chapterCode: string | null;
  status: UserStatus;
  featureOverrides?: FeatureOverrides;
  capabilities?: FeatureMap;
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
  registration_required: number;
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

export interface ChapterRecord {
  code: string;
  name: string;
  flag: string;
  lat: number | null;
  lng: number | null;
  custom_html: string;
  published: number;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ChapterMemberRecord {
  id: string;
  chapter_code: string;
  full_name: string;
  role_title: string;
  bio: string;
  contact: string;
  slug: string | null;
  user_id: string | null;
  institution: string;
  photo_url: string;
  bio_md: string;
  research_interests: string;
  links_json: string;
  is_lead: number;
  published: number;
  sort_order: number;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
  /** Proposed public-field edits awaiting coordinator review (migration 0023). */
  pending_json?: string | null;
  pending_submitted_at?: string | null;
  review_note?: string;
}

export interface ChapterGeoMapRecord {
  chapter_code: string;
  title: string;
  summary: string;
  center_lat: number | null;
  center_lng: number | null;
  zoom: number | null;
  attribution: string;
  geojson_text: string;
  published: number;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface CmsPageRecord {
  id: string;
  slug: string;
  title: string;
  eyebrow: string;
  summary: string;
  body_md: string;
  hero_image_url: string;
  seo_title: string;
  seo_description: string;
  sections_json: string;
  published: number;
  version: number;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface OutreachItemRecord {
  id: string;
  slug: string | null;
  chapter_code: string | null;
  title: string;
  summary: string;
  date_label: string;
  event_url: string;
  kicker: string;
  byline_text: string;
  byline_name: string;
  lede: string;
  body_md: string;
  steps_json: string;
  facts_json: string;
  acknowledgements_json: string;
  afterword: string;
  closing: string;
  images_json: string;
  sort_order: number;
  published: number;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
  /** Youth leader credited for the story (migration 0023). */
  leader_member_id?: string | null;
}

export type OutreachPlanStatus =
  | "draft"
  | "submitted"
  | "changes_requested"
  | "approved"
  | "report_submitted"
  | "published"
  | "cancelled";

export interface OutreachPlanRecord {
  id: string;
  chapter_code: string;
  leader_member_id: string | null;
  created_by: string | null;
  title: string;
  starts_on: string;
  place: string;
  venue: string;
  audience: string;
  expected_reach: number;
  goals: string;
  team: string;
  needs: string;
  status: OutreachPlanStatus;
  review_note: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  report_md: string;
  actual_reach: number;
  images_json: string;
  outreach_item_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface PastEventRecord {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  year_label: string;
  dates_label: string;
  venue: string;
  location: string;
  summary: string;
  body_md: string;
  facts_json: string;
  sections_json: string;
  aims_json: string;
  vision: string;
  sort_order: number;
  published: number;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ApplicationTriageRecord {
  firestore_doc_id: string;
  applicant_name: string;
  applicant_email: string;
  location: string;
  interest: string;
  status: "new" | "reviewed" | "approved" | "archived";
  notes: string;
  assigned_chapter_code: string | null;
  notified_at: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface AuditLogRecord {
  id: string;
  actor_id: string | null;
  actor_email: string | null;
  action: string;
  target_type: string;
  target_id: string;
  metadata_json: string;
  created_at: string;
}

// Email Oracle outbox (migration 0022). Queued rows are human-authored mail
// awaiting Core Admin approval; sent/failed rows also record automatic system
// mail so the Email Oracle panel is a single global view by category.
export type EmailOutboxStatus = "queued" | "sending" | "sent" | "failed" | "rejected";

export interface EmailOutboxRecord {
  id: string;
  campaign_id: string | null;
  category: string;
  mode: string;
  to_address: string;
  to_name: string | null;
  subject: string;
  text_body: string;
  html_body: string;
  reply_to: string | null;
  status: EmailOutboxStatus;
  requested_by_id: string | null;
  requested_by_email: string | null;
  requested_by_name: string | null;
  approved_by_id: string | null;
  approved_by_email: string | null;
  approved_at: string | null;
  rejection_reason: string | null;
  provider_used: string | null;
  provider_message_id: string | null;
  last_error: string | null;
  related_type: string | null;
  related_id: string | null;
  created_at: string;
  updated_at: string;
}

/** One onboarding attempt from the Members Sheet (migration 0025). */
export interface MemberOnboardingSendRecord {
  id: string;
  member_id: string;
  chapter_code: string;
  user_id: string | null;
  email: string;
  method: string;
  status: "sent" | "failed";
  provider_used: string | null;
  firebase_result: string;
  error: string | null;
  sent_by_id: string | null;
  sent_by_email: string;
  created_at: string;
  updated_at: string;
}

export interface TlmCollectionRecord {
  id: string;
  slug: string;
  title: string;
  summary: string;
  description_md: string;
  visibility: "public" | "members" | "chapter" | "event_participants" | "private";
  chapter_code: string | null;
  event_id: string | null;
  published: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface TlmItemRecord {
  id: string;
  collection_id: string;
  title: string;
  item_type: "markdown" | "link" | "file" | "video" | "quiz";
  content_md: string;
  resource_url: string;
  quiz_json: string;
  release_at: string | null;
  sort_order: number;
  is_required: number;
  published: number;
  created_at: string;
  updated_at: string;
}

export interface TlmGrantRecord {
  id: string;
  collection_id: string;
  subject_type: "role" | "chapter" | "user" | "event";
  subject_value: string;
  min_reg_status: "confirmed" | "checked_in" | "all_active";
  expires_at: string | null;
  created_at: string;
}

export interface TlmProgressRecord {
  id: string;
  item_id: string;
  actor_key: string;
  completed: number;
  quiz_score: number | null;
  completed_at: string | null;
  updated_at: string;
}

export interface MediaAssetRecord {
  id: string;
  object_key: string;
  filename: string;
  content_type: string;
  bytes: number;
  visibility: "public" | "tlm";
  chapter_code: string | null;
  tlm_item_id: string | null;
  uploaded_by: string | null;
  created_at: string;
}

export type FinancePermission = "viewer" | "submitter" | "approver" | "manager";
export type FinancePortfolioKind = "operations" | "chapter" | "event_grant" | "infrastructure" | "program";
export type FinanceEntryKind = "recurring_bill" | "expense" | "event_grant" | "inflow" | "reimbursement";
export type FinanceCadence = "none" | "monthly" | "quarterly" | "annual";
export type FinanceEntryStatus = "pending" | "approved" | "paid" | "rejected" | "cancelled";

export interface FinancePortfolioRecord {
  id: string;
  slug: string;
  name: string;
  description: string;
  portfolio_kind: FinancePortfolioKind;
  parent_portfolio_id: string | null;
  chapter_code: string | null;
  event_id: string | null;
  currency: string;
  budget_minor: number;
  status: "active" | "archived";
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface FinancePortfolioLinkRecord {
  id: string;
  source_portfolio_id: string;
  target_portfolio_id: string;
  link_type: "linked" | "grant_source" | "co_funded";
  notes: string;
  created_by: string | null;
  created_at: string;
}

export interface FinancePortfolioGrantRecord {
  id: string;
  portfolio_id: string;
  user_id: string;
  permission: FinancePermission;
  expires_at: string | null;
  created_by: string | null;
  created_at: string;
}

/** One slice of a split finance entry, attributed to a non-primary (or primary) portfolio. */
export interface FinanceEntryAllocationRecord {
  id: string;
  entry_id: string;
  portfolio_id: string;
  amount_minor: number;
  currency: string;
  created_by: string | null;
  created_at: string;
}

/** API input for one allocation slice (JSON camelCase). */
export interface FinanceEntryAllocationInput {
  portfolioId: string;
  amountMinor: number;
}

/** Read-only global finance visibility grant (Core-Admin administered). */
export interface FinanceGlobalGrantRecord {
  id: string;
  user_id: string;
  permission: "viewer";
  expires_at: string | null;
  created_by: string | null;
  created_at: string;
}

/** Minimal user option returned by `/api/finance` for assignee/executor/beneficiary pickers. */
export interface FinancePersonRecord {
  id: string;
  email: string;
  display_name: string;
}

export interface FinanceEntryRecord {
  id: string;
  portfolio_id: string;
  entry_kind: FinanceEntryKind;
  title: string;
  vendor_or_source: string;
  category: string;
  amount_minor: number;
  currency: string;
  is_recurring: number;
  cadence: FinanceCadence;
  next_due_at: string | null;
  event_id: string | null;
  status: FinanceEntryStatus;
  receipt_object_key: string | null;
  receipt_filename: string;
  receipt_content_type: string;
  notes: string;
  submitted_by: string | null;
  approved_by: string | null;
  /** Responsible assignee — the user accountable for this spend (defaults to the submitter). */
  assigned_to_user_id: string | null;
  /** User who actually carried out the purchase/activity (defaults to the submitter). */
  executor_user_id: string | null;
  /** Beneficiary system user (who benefited / was reimbursed), when they are a GeoHive user. */
  beneficiary_user_id: string | null;
  /** Free-text beneficiary for an external person/group who is not a GeoHive user. */
  beneficiary_name: string;
  paid_at: string | null;
  created_at: string;
  updated_at: string;
}

export type GeoLinkKind = "bio" | "blog" | "shortlink";

export interface LinkProfileRecord {
  id: string;
  handle: string;
  display_name: string;
  eyebrow: string;
  bio: string;
  location_label: string;
  chapter_code: string | null;
  website_url: string;
  published: number;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface GeoLinkRecord {
  id: string;
  profile_handle: string;
  kind: GeoLinkKind;
  slug: string | null;
  short_slug: string | null;
  title: string;
  url: string;
  summary: string;
  body_md: string;
  category: string;
  tags_json: string;
  badge: string;
  author_name: string;
  chapter_code: string | null;
  is_pinned: number;
  published: number;
  published_at: string;
  expires_at: string | null;
  sort_order: number;
  click_count: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ShortlinkDailyStatRecord {
  short_slug: string;
  day_utc: string;
  clicks: number;
}

export interface GeoHiveEnv {
  DB: D1Database;
  PUBLIC_TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  TICKET_SIGNING_SECRET?: string;
  /** "1" only on the separate demo Worker / local demo: enables /demo sign-in (never production). */
  GEOHIVE_DEMO?: string;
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
  GITHUB_TOKEN?: string;
  DEPLOY_CALLBACK_SECRET?: string;
  KEEPALIVE_TOKEN?: string;
  NOTIFY_TOKEN?: string;
  CHAPTER_IMPORT_TOKEN?: string;
  PREVIEW_SIGNING_SECRET?: string;
  CF_PURGE_API_TOKEN?: string;
  CF_ZONE_ID_IGYMWEB?: string;
  CF_ZONE_ID_GEOLINKS?: string;
  ENVIRONMENT?: string;
  FIREBASE_AUTH_PROJECT_ID?: string;
  FIREBASE_SERVICE_ACCOUNT?: string;
  /** Optional Identity Toolkit REST base override (tests point this locally). */
  FIREBASE_AUTH_REST_BASE_URL?: string;
  BOOTSTRAP_ADMIN_EMAILS?: string;
  B2_ENDPOINT?: string;
  B2_BUCKET?: string;
  B2_KEY_ID?: string;
  B2_APP_KEY?: string;
}
