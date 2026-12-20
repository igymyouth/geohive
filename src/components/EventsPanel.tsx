import { useState } from "react";
import EventsListCard from "./EventsListCard";
import RegistrationsPanel from "./RegistrationsPanel";
import AddPanel from "./AddPanel";
import EventFormPanel from "./EventFormPanel";
import {
  buildEventSaveBody,
  buildRegistrationsCsv,
  emptyEventFormValues,
  eventFormValuesFromRecord,
  externalRegistrationBlocker,
  registrationsCsvFilename,
  type EventFormValues,
} from "../lib/dashboard-events";
import type { EventRecord, RegistrationRecord, SessionUser } from "../lib/types";

interface Props {
  initialUser: SessionUser;
  isCoreAdmin: boolean;
  canManageAnyEvent: boolean;
  events: EventRecord[];
  onEventsReload: () => Promise<void>;
  onBanner: (b: { kind: "ok" | "err"; text: string } | null) => void;
}

export default function EventsPanel({
  initialUser,
  isCoreAdmin,
  canManageAnyEvent,
  events,
  onEventsReload,
  onBanner,
}: Props) {
  const [eventsView, setEventsView] = useState<"list" | "calendar">("list");
  const [selectedEvent, setSelectedEvent] = useState<EventRecord | null>(null);
  const [editingSlug, setEditingSlug] = useState<string | null>(null);
  const [registrations, setRegistrations] = useState<RegistrationRecord[]>([]);
  const [evTitle, setEvTitle] = useState("");
  const [evSlug, setEvSlug] = useState("");
  const [evType, setEvType] = useState<EventRecord["event_type"]>("workshop");
  const [evChapter, setEvChapter] = useState(initialUser.chapterCode || "");
  const [evLocation, setEvLocation] = useState("Online");
  const [evIsVirtual, setEvIsVirtual] = useState(true);
  const [evStartsAt, setEvStartsAt] = useState("2026-12-28T15:00");
  const [evEndsAt, setEvEndsAt] = useState("");
  const [evTimezone, setEvTimezone] = useState("UTC");
  const [evRegRequired, setEvRegRequired] = useState(true);
  const [evRegMode, setEvRegMode] = useState<EventRecord["registration_mode"]>("open");
  const [evExternalUrl, setEvExternalUrl] = useState("");
  const [evCapacity, setEvCapacity] = useState("100");
  const [evSummary, setEvSummary] = useState("");
  const [evDescriptionMd, setEvDescriptionMd] = useState("");
  const [evPublished, setEvPublished] = useState(true);

  // Broadcast emailer state
  const [bcAudience, setBcAudience] = useState<"confirmed" | "all_active" | "waitlisted">("confirmed");
  const [bcSubject, setBcSubject] = useState("");
  const [bcMessageMd, setBcMessageMd] = useState("");
  const [bcSending, setBcSending] = useState(false);

  const applyEventFormValues = (v: EventFormValues) => {
    setEvTitle(v.title);
    setEvSlug(v.slug);
    setEvType(v.eventType);
    setEvChapter(v.chapterCode);
    setEvLocation(v.locationText);
    setEvIsVirtual(v.isVirtual);
    setEvStartsAt(v.startsAt);
    setEvEndsAt(v.endsAt);
    setEvTimezone(v.timezone);
    setEvRegRequired(v.registrationRequired);
    setEvRegMode(v.registrationMode);
    setEvExternalUrl(v.externalUrl);
    setEvCapacity(v.capacity);
    setEvSummary(v.summary);
    setEvDescriptionMd(v.descriptionMd);
    setEvPublished(v.published);
  };

  const resetEventForm = () => {
    setEditingSlug(null);
    applyEventFormValues(emptyEventFormValues(initialUser.chapterCode || ""));
  };

  const startEditEvent = (ev: EventRecord) => {
    setEditingSlug(ev.slug);
    applyEventFormValues(eventFormValuesFromRecord(ev));
  };

  const handleCreateEvent = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    onBanner(null);
    const isEditing = Boolean(editingSlug);
    const endpoint = isEditing
      ? `/api/events/${encodeURIComponent(editingSlug!)}/manage`
      : "/api/events";

    const res = await fetch(endpoint, {
      method: isEditing ? "PATCH" : "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(
        buildEventSaveBody(
          {
            title: evTitle,
            slug: evSlug,
            eventType: evType,
            chapterCode: evChapter,
            locationText: evLocation,
            isVirtual: evIsVirtual,
            startsAt: evStartsAt,
            endsAt: evEndsAt,
            timezone: evTimezone,
            registrationRequired: evRegRequired,
            registrationMode: evRegMode,
            externalUrl: evExternalUrl,
            capacity: evCapacity,
            summary: evSummary,
            descriptionMd: evDescriptionMd,
            published: evPublished,
          },
          { isEditing, isCoreAdmin, userChapterCode: initialUser.chapterCode },
        ),
      ),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      onBanner({ kind: "err", text: data.error || "Failed to save event." });
      return;
    }
    resetEventForm();
    onBanner({ kind: "ok", text: isEditing ? "Event updated." : "Event created." });
    await onEventsReload();
  };

  const handleTriageRegistration = async (
    reg: RegistrationRecord,
    patch: { status?: RegistrationRecord["status"]; resendPass?: boolean },
  ) => {
    if (!selectedEvent) return;
    onBanner(null);
    const res = await fetch(
      `/api/events/${encodeURIComponent(selectedEvent.slug)}/registrations/${encodeURIComponent(reg.id)}`,
      {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(patch),
      },
    );
    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      registration?: RegistrationRecord;
      emailResult?: {
        ok: boolean;
        queued?: boolean;
        provider: string | null;
        error?: string;
      } | null;
    };
    if (!res.ok || !data.registration) {
      onBanner({ kind: "err", text: data.error || "Failed to update registration." });
      return;
    }
    setRegistrations((prev) => prev.map((r) => (r.id === reg.id ? data.registration! : r)));
    await onEventsReload();
    const emailNote = data.emailResult
      ? data.emailResult.queued
        ? " The email is waiting for a Core Admin to approve it (Emails to approve)."
        : data.emailResult.error
          ? ` Email not sent: ${data.emailResult.error}`
          : data.emailResult.ok
            ? ` Email sent via ${data.emailResult.provider}.`
            : " Email delivery failed (check provider keys)."
      : "";
    onBanner({ kind: "ok", text: `Updated ${reg.full_name} (${data.registration.status}).${emailNote}` });
  };

  const handleBroadcast = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!selectedEvent) return;
    onBanner(null);
    setBcSending(true);
    try {
      const res = await fetch(`/api/events/${encodeURIComponent(selectedEvent.slug)}/broadcast`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          audience: bcAudience,
          subject: bcSubject,
          messageMd: bcMessageMd,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        queued?: boolean;
        queuedCount?: number;
        sentCount?: number;
        failedCount?: number;
        total?: number;
      };
      if (!res.ok) {
        onBanner({ kind: "err", text: data.error || "Broadcast failed." });
        return;
      }
      onBanner({
        kind: "ok",
        text: data.queued
          ? `Broadcast queued for Core Admin approval: ${data.queuedCount ?? 0}/${data.total ?? 0} email(s) waiting in Emails to approve. Nothing has been sent yet.`
          : `Broadcast processed: ${data.sentCount ?? 0}/${data.total ?? 0} sent, ${data.failedCount ?? 0} failed.`,
      });
      if (data.queued || (data.sentCount ?? 0) > 0) {
        setBcSubject("");
        setBcMessageMd("");
      }
    } finally {
      setBcSending(false);
    }
  };

  const handleTogglePublish = async (ev: EventRecord) => {
    onBanner(null);
    const blocker = externalRegistrationBlocker(ev);
    if (blocker) {
      onBanner({ kind: "err", text: blocker });
      return;
    }
    const res = await fetch(`/api/events/${encodeURIComponent(ev.slug)}/manage`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ published: ev.published === 0 }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      onBanner({ kind: "err", text: data.error || "Unable to update event." });
      return;
    }
    await onEventsReload();
  };

  const handleToggleRegistration = async (ev: EventRecord) => {
    onBanner(null);
    const blocker = externalRegistrationBlocker(ev);
    if (blocker) {
      onBanner({ kind: "err", text: blocker });
      return;
    }
    const nextRequired = ev.registration_required === 0;
    const res = await fetch(`/api/events/${encodeURIComponent(ev.slug)}/manage`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        registrationRequired: nextRequired,
        // Registration mode is inert without registration; keep the row coherent.
        ...(!nextRequired && ev.registration_mode === "external"
          ? { registrationMode: "open" }
          : {}),
      }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      onBanner({ kind: "err", text: data.error || "Unable to update registration setting." });
      return;
    }
    onBanner({
      kind: "ok",
      text: `Registration ${nextRequired ? "enabled" : "disabled"} for "${ev.title}".`,
    });
    await onEventsReload();
  };

  const handleInspectRegistrations = async (ev: EventRecord) => {
    onBanner(null);
    const res = await fetch(`/api/events/${encodeURIComponent(ev.slug)}/manage`);
    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      registrations?: RegistrationRecord[];
    };
    if (!res.ok) {
      onBanner({ kind: "err", text: data.error || "Unable to load registrations." });
      return;
    }
    setSelectedEvent(ev);
    setRegistrations(data.registrations || []);
  };

  const exportRegistrationsCsv = () => {
    if (!selectedEvent) return;
    const blob = new Blob([buildRegistrationsCsv(registrations)], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = registrationsCsvFilename(selectedEvent.slug);
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
        <div className="panel-stack">
          {/* The form opens on request ("+ New event") or when editing; the list gets the full width. */}
          {canManageAnyEvent ? (
            <AddPanel label="+ New event" forceOpen={Boolean(editingSlug)} onClose={resetEventForm}>
            <EventFormPanel
              initialUser={initialUser}
              isCoreAdmin={isCoreAdmin}
              editingSlug={editingSlug}
              evTitle={evTitle}
              setEvTitle={setEvTitle}
              evSlug={evSlug}
              setEvSlug={setEvSlug}
              evType={evType}
              setEvType={setEvType}
              evChapter={evChapter}
              setEvChapter={setEvChapter}
              evLocation={evLocation}
              setEvLocation={setEvLocation}
              evIsVirtual={evIsVirtual}
              setEvIsVirtual={setEvIsVirtual}
              evStartsAt={evStartsAt}
              setEvStartsAt={setEvStartsAt}
              evEndsAt={evEndsAt}
              setEvEndsAt={setEvEndsAt}
              evTimezone={evTimezone}
              setEvTimezone={setEvTimezone}
              evRegRequired={evRegRequired}
              setEvRegRequired={setEvRegRequired}
              evRegMode={evRegMode}
              setEvRegMode={setEvRegMode}
              evExternalUrl={evExternalUrl}
              setEvExternalUrl={setEvExternalUrl}
              evCapacity={evCapacity}
              setEvCapacity={setEvCapacity}
              evSummary={evSummary}
              setEvSummary={setEvSummary}
              evDescriptionMd={evDescriptionMd}
              setEvDescriptionMd={setEvDescriptionMd}
              evPublished={evPublished}
              setEvPublished={setEvPublished}
              onSubmit={handleCreateEvent}
              onCancelEdit={resetEventForm}
            />
            </AddPanel>
          ) : (
            <div className="card">
              <p style={{ margin: 0 }}>Only coordinators can schedule events. Ask the I-GYM coordinator if you need to.</p>
            </div>
          )}

          <EventsListCard
            initialUser={initialUser}
            isCoreAdmin={isCoreAdmin}
            events={events}
            eventsView={eventsView}
            setEventsView={setEventsView}
            onEditEvent={startEditEvent}
            onTogglePublish={handleTogglePublish}
            onToggleRegistration={handleToggleRegistration}
            onInspectRegistrations={handleInspectRegistrations}
          >
            {selectedEvent && (
              <RegistrationsPanel
                selectedEvent={selectedEvent}
                registrations={registrations}
                bcAudience={bcAudience}
                setBcAudience={setBcAudience}
                bcSubject={bcSubject}
                setBcSubject={setBcSubject}
                bcMessageMd={bcMessageMd}
                setBcMessageMd={setBcMessageMd}
                bcSending={bcSending}
                onExportCsv={exportRegistrationsCsv}
                onTriage={handleTriageRegistration}
                onBroadcast={handleBroadcast}
              />
            )}
          </EventsListCard>
        </div>
  );
}
