import type { EventRecord, RegistrationRecord } from "./types";

// Pure helpers for the dashboard Events tab, extracted from DashboardApp so
// they can be unit-tested without rendering.

export function buildRegistrationsCsv(registrations: RegistrationRecord[]): string {
  const headers = ["ticket_code", "full_name", "email", "status", "country_or_city", "affiliation", "created_at"];
  const lines = [
    headers.join(","),
    ...registrations.map((r) =>
      [r.ticket_code, r.full_name, r.email, r.status, r.country_or_city, r.affiliation, r.created_at]
        .map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`)
        .join(","),
    ),
  ];
  return lines.join("\n");
}

export function registrationsCsvFilename(slug: string): string {
  return `${slug}-registrations.csv`;
}

/**
 * Guard shared by the publish/registration quick toggles: an event in
 * `external` mode without a URL would fail the strict API invariant, so the
 * dashboard blocks the toggle with this message instead.
 */
export function externalRegistrationBlocker(
  ev: Pick<EventRecord, "title" | "registration_mode" | "external_url">,
): string | null {
  if (ev.registration_mode === "external" && !ev.external_url) {
    return `"${ev.title}" uses external registration but has no URL. Set the external URL (or change the mode) in the event form first.`;
  }
  return null;
}

export interface EventFormValues {
  title: string;
  slug: string;
  eventType: EventRecord["event_type"];
  chapterCode: string;
  locationText: string;
  isVirtual: boolean;
  startsAt: string;
  endsAt: string;
  timezone: string;
  registrationRequired: boolean;
  registrationMode: EventRecord["registration_mode"];
  externalUrl: string;
  capacity: string;
  summary: string;
  descriptionMd: string;
  published: boolean;
}

export function emptyEventFormValues(defaultChapterCode: string): EventFormValues {
  return {
    title: "",
    slug: "",
    eventType: "workshop",
    chapterCode: defaultChapterCode,
    locationText: "Online",
    isVirtual: true,
    startsAt: "2026-12-28T15:00",
    endsAt: "",
    timezone: "UTC",
    registrationRequired: true,
    registrationMode: "open",
    externalUrl: "",
    capacity: "100",
    summary: "",
    descriptionMd: "",
    published: true,
  };
}

export function eventFormValuesFromRecord(ev: EventRecord): EventFormValues {
  return {
    title: ev.title,
    slug: ev.slug,
    eventType: ev.event_type,
    chapterCode: ev.chapter_code || "",
    locationText: ev.location_text,
    isVirtual: ev.is_virtual === 1,
    startsAt: ev.starts_at ? ev.starts_at.slice(0, 16) : "",
    endsAt: ev.ends_at ? ev.ends_at.slice(0, 16) : "",
    timezone: ev.timezone || "UTC",
    registrationRequired: ev.registration_required !== 0,
    registrationMode: ev.registration_mode,
    externalUrl: ev.external_url || "",
    capacity: ev.capacity ? String(ev.capacity) : "",
    summary: ev.summary,
    descriptionMd: ev.description_md,
    published: ev.published === 1,
  };
}

/** camelCase POST/PATCH body for the event form (slug only when creating). */
export function buildEventSaveBody(
  values: EventFormValues,
  opts: { isEditing: boolean; isCoreAdmin: boolean; userChapterCode: string | null | undefined },
): Record<string, unknown> {
  return {
    title: values.title,
    ...(opts.isEditing ? {} : { slug: values.slug || undefined }),
    eventType: values.eventType,
    chapterCode: opts.isCoreAdmin ? values.chapterCode || null : opts.userChapterCode,
    locationText: values.locationText,
    isVirtual: values.isVirtual,
    startsAt: values.startsAt,
    endsAt: values.endsAt || null,
    timezone: values.timezone,
    registrationRequired: values.registrationRequired,
    registrationMode: values.registrationMode,
    externalUrl: values.registrationMode === "external" ? values.externalUrl.trim() || null : null,
    capacity: values.capacity ? Number(values.capacity) : null,
    summary: values.summary,
    descriptionMd: values.descriptionMd,
    published: values.published,
  };
}
