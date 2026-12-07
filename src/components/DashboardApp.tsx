import { useCallback, useEffect, useState } from "react";
import { signOutGeoHive } from "../lib/firebase-client";
import EventCalendar from "./EventCalendar";
import ChaptersPanel from "./ChaptersPanel";
import TlmManagerPanel from "./TlmManagerPanel";
import ApplicationsBridgePanel from "./ApplicationsBridgePanel";
import MediaLibraryPanel from "./MediaLibraryPanel";
import MemberProfilePanel from "./MemberProfilePanel";
import FinancePanel from "./FinancePanel";
import { parseFeatureOverrides, resolveUserCapabilities } from "../lib/rbac";
import type {
  CmsConfigRecord,
  DbUser,
  DeployJobRecord,
  EventRecord,
  FeatureKey,
  RegistrationRecord,
  SessionUser,
  UserRole,
  UserStatus,
} from "../lib/types";

interface Props {
  initialUser: SessionUser;
}

type TabKey = "events" | "chapters" | "tlm" | "media" | "expenses" | "profile" | "configs" | "deploys" | "users" | "igymweb";

const SURGICAL_FEATURE_KEYS: FeatureKey[] = [
  "events",
  "cms",
  "tlm",
  "media",
  "expenses",
  "deploys",
  "applications",
  "profile",
];

export default function DashboardApp({ initialUser }: Props) {
  const isCoreAdmin = initialUser.role === "core_admin";
  const canManageAnyEvent = isCoreAdmin || initialUser.role === "chapter_coordinator";
  const caps = initialUser.capabilities ?? resolveUserCapabilities(initialUser);

  const visibleTabs: Array<[TabKey, string]> = [
    ...(caps.events && canManageAnyEvent ? ([["events", "Events & Registration"]] as Array<[TabKey, string]>) : []),
    ...(caps.cms && canManageAnyEvent ? ([["chapters", "Members Sheet & CMS"]] as Array<[TabKey, string]>) : []),
    ...(caps.tlm && canManageAnyEvent ? ([["tlm", "TLM / LMS"]] as Array<[TabKey, string]>) : []),
    ...(caps.media && canManageAnyEvent ? ([["media", "Media & B2"]] as Array<[TabKey, string]>) : []),
    ...(caps.expenses ? ([["expenses", "Expenses & Budgets"]] as Array<[TabKey, string]>) : []),
    ...(caps.deploys ? ([["deploys", "Attested Deploys"]] as Array<[TabKey, string]>) : []),
    ...(caps.applications ? ([["igymweb", "Applications & Audit"]] as Array<[TabKey, string]>) : []),
    ...(isCoreAdmin && caps.configs ? ([["configs", "Config & Flags"]] as Array<[TabKey, string]>) : []),
    ...(isCoreAdmin ? ([["users", "RBAC Roster"]] as Array<[TabKey, string]>) : []),
    ...(caps.profile ? ([["profile", "My Personal Page"]] as Array<[TabKey, string]>) : []),
  ];

  const [tab, setTab] = useState<TabKey>(visibleTabs[0]?.[0] || "profile");
  const [banner, setBanner] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  // Events state
  const [events, setEvents] = useState<EventRecord[]>([]);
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
  const [evRegMode, setEvRegMode] = useState<EventRecord["registration_mode"]>("open");
  const [evCapacity, setEvCapacity] = useState("100");
  const [evSummary, setEvSummary] = useState("");
  const [evDescriptionMd, setEvDescriptionMd] = useState("");
  const [evPublished, setEvPublished] = useState(true);

  // Broadcast emailer state
  const [bcAudience, setBcAudience] = useState<"confirmed" | "all_active" | "waitlisted">("confirmed");
  const [bcSubject, setBcSubject] = useState("");
  const [bcMessageMd, setBcMessageMd] = useState("");
  const [bcSending, setBcSending] = useState(false);

  // Configs state
  const [configs, setConfigs] = useState<CmsConfigRecord[]>([]);
  const [cfgKey, setCfgKey] = useState("");
  const [cfgScope, setCfgScope] = useState<CmsConfigRecord["scope"]>("igymweb");
  const [cfgJson, setCfgJson] = useState("{}");
  const [cfgDesc, setCfgDesc] = useState("");
  const [cfgVersion, setCfgVersion] = useState<number | undefined>(undefined);

  // Deploys state
  const [jobs, setJobs] = useState<DeployJobRecord[]>([]);
  const [publishState, setPublishState] = useState<{ status: string; dirty: number; active_job_id: string | null } | null>(null);
  const [deploySummary, setDeploySummary] = useState("Sync GeoHive event/chapter updates to igymweb");
  const [deployWorkflow, setDeployWorkflow] = useState("geohive-deploy.yml");

  // Users state
  const [users, setUsers] = useState<Omit<DbUser, "firebase_uid" | "auth_providers">[]>([]);
  const [newEmail, setNewEmail] = useState("");
  const [newName, setNewName] = useState("");
  const [newRole, setNewRole] = useState<UserRole>("chapter_coordinator");
  const [newChapter, setNewChapter] = useState("");

  const loadEvents = useCallback(async () => {
    const res = await fetch("/api/events");
    if (res.ok) {
      const data = (await res.json()) as { events: EventRecord[] };
      setEvents(data.events || []);
    }
  }, []);

  const loadConfigs = useCallback(async () => {
    const res = await fetch("/api/configs");
    if (res.ok) {
      const data = (await res.json()) as { configs: CmsConfigRecord[] };
      setConfigs(data.configs || []);
    }
  }, []);

  const loadDeploys = useCallback(async () => {
    const res = await fetch("/api/deploy");
    if (res.ok) {
      const data = (await res.json()) as {
        jobs: DeployJobRecord[];
        publishState?: { status: string; dirty: number; active_job_id: string | null } | null;
      };
      setJobs(data.jobs || []);
      setPublishState(data.publishState || null);
    }
  }, []);

  const loadUsers = useCallback(async () => {
    if (!isCoreAdmin) return;
    const res = await fetch("/api/users");
    if (res.ok) {
      const data = (await res.json()) as { users: Omit<DbUser, "firebase_uid" | "auth_providers">[] };
      setUsers(data.users || []);
    }
  }, [isCoreAdmin]);

  useEffect(() => {
    if (caps.events && canManageAnyEvent) loadEvents();
    if (caps.configs && isCoreAdmin) loadConfigs();
    if (caps.deploys) loadDeploys();
    loadUsers();
  }, [caps.events, caps.configs, caps.deploys, canManageAnyEvent, isCoreAdmin, loadEvents, loadConfigs, loadDeploys, loadUsers]);

  const resetEventForm = () => {
    setEditingSlug(null);
    setEvTitle("");
    setEvSlug("");
    setEvType("workshop");
    setEvChapter(initialUser.chapterCode || "");
    setEvLocation("Online");
    setEvIsVirtual(true);
    setEvStartsAt("2026-12-28T15:00");
    setEvEndsAt("");
    setEvTimezone("UTC");
    setEvRegMode("open");
    setEvCapacity("100");
    setEvSummary("");
    setEvDescriptionMd("");
    setEvPublished(true);
  };

  const startEditEvent = (ev: EventRecord) => {
    setEditingSlug(ev.slug);
    setEvTitle(ev.title);
    setEvSlug(ev.slug);
    setEvType(ev.event_type);
    setEvChapter(ev.chapter_code || "");
    setEvLocation(ev.location_text);
    setEvIsVirtual(ev.is_virtual === 1);
    setEvStartsAt(ev.starts_at ? ev.starts_at.slice(0, 16) : "");
    setEvEndsAt(ev.ends_at ? ev.ends_at.slice(0, 16) : "");
    setEvTimezone(ev.timezone || "UTC");
    setEvRegMode(ev.registration_mode);
    setEvCapacity(ev.capacity ? String(ev.capacity) : "");
    setEvSummary(ev.summary);
    setEvDescriptionMd(ev.description_md);
    setEvPublished(ev.published === 1);
  };

  const handleCreateEvent = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBanner(null);
    const isEditing = Boolean(editingSlug);
    const endpoint = isEditing
      ? `/api/events/${encodeURIComponent(editingSlug!)}/manage`
      : "/api/events";

    const res = await fetch(endpoint, {
      method: isEditing ? "PATCH" : "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: evTitle,
        ...(isEditing ? {} : { slug: evSlug || undefined }),
        eventType: evType,
        chapterCode: isCoreAdmin ? evChapter || null : initialUser.chapterCode,
        locationText: evLocation,
        isVirtual: evIsVirtual,
        startsAt: evStartsAt,
        endsAt: evEndsAt || null,
        timezone: evTimezone,
        registrationMode: evRegMode,
        capacity: evCapacity ? Number(evCapacity) : null,
        summary: evSummary,
        descriptionMd: evDescriptionMd,
        published: evPublished,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setBanner({ kind: "err", text: data.error || "Failed to save event." });
      return;
    }
    resetEventForm();
    setBanner({ kind: "ok", text: isEditing ? "Event updated." : "Event created." });
    await loadEvents();
  };

  const handleTriageRegistration = async (
    reg: RegistrationRecord,
    patch: { status?: RegistrationRecord["status"]; resendPass?: boolean },
  ) => {
    if (!selectedEvent) return;
    setBanner(null);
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
      emailResult?: { ok: boolean; provider: string | null } | null;
    };
    if (!res.ok || !data.registration) {
      setBanner({ kind: "err", text: data.error || "Failed to update registration." });
      return;
    }
    setRegistrations((prev) => prev.map((r) => (r.id === reg.id ? data.registration! : r)));
    await loadEvents();
    const emailNote = data.emailResult
      ? data.emailResult.ok
        ? ` Email sent via ${data.emailResult.provider}.`
        : " Email delivery failed (check provider keys)."
      : "";
    setBanner({ kind: "ok", text: `Updated ${reg.full_name} (${data.registration.status}).${emailNote}` });
  };

  const handleBroadcast = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!selectedEvent) return;
    setBanner(null);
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
        sentCount?: number;
        failedCount?: number;
        total?: number;
        lastError?: string;
      };
      if (!res.ok) {
        setBanner({ kind: "err", text: data.error || "Broadcast failed." });
        return;
      }
      setBanner({
        kind: (data.sentCount ?? 0) > 0 ? "ok" : "err",
        text: `Broadcast processed: ${data.sentCount ?? 0}/${data.total ?? 0} sent, ${data.failedCount ?? 0} failed.${data.lastError ? ` (${data.lastError})` : ""}`,
      });
      if ((data.sentCount ?? 0) > 0) {
        setBcSubject("");
        setBcMessageMd("");
      }
    } finally {
      setBcSending(false);
    }
  };

  const handleTogglePublish = async (ev: EventRecord) => {
    setBanner(null);
    const res = await fetch(`/api/events/${encodeURIComponent(ev.slug)}/manage`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ published: ev.published === 0 }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setBanner({ kind: "err", text: data.error || "Unable to update event." });
      return;
    }
    await loadEvents();
  };

  const handleInspectRegistrations = async (ev: EventRecord) => {
    setBanner(null);
    const res = await fetch(`/api/events/${encodeURIComponent(ev.slug)}/manage`);
    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      registrations?: RegistrationRecord[];
    };
    if (!res.ok) {
      setBanner({ kind: "err", text: data.error || "Unable to load registrations." });
      return;
    }
    setSelectedEvent(ev);
    setRegistrations(data.registrations || []);
  };

  const exportRegistrationsCsv = () => {
    if (!selectedEvent) return;
    const headers = ["ticket_code", "full_name", "email", "status", "country_or_city", "affiliation", "created_at"];
    const lines = [
      headers.join(","),
      ...registrations.map((r) =>
        [
          r.ticket_code,
          r.full_name,
          r.email,
          r.status,
          r.country_or_city,
          r.affiliation,
          r.created_at,
        ]
          .map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`)
          .join(","),
      ),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${selectedEvent.slug}-registrations.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSaveConfig = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBanner(null);
    const res = await fetch("/api/configs", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        key: cfgKey,
        scope: cfgScope,
        valueJson: cfgJson,
        description: cfgDesc,
        expectedVersion: cfgVersion,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setBanner({ kind: "err", text: data.error || "Failed to save config." });
      return;
    }
    setBanner({ kind: "ok", text: `Saved config "${cfgKey}".` });
    setCfgVersion(undefined);
    await loadConfigs();
  };

  const handleTriggerDeploy = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBanner(null);
    const res = await fetch("/api/deploy", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        summary: deploySummary,
        workflowFile: deployWorkflow,
        scope: isCoreAdmin ? "global" : "chapter",
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      dispatched?: boolean;
      coalesced?: boolean;
      note?: string;
      error?: string;
    };
    if (!res.ok) {
      setBanner({ kind: "err", text: data.error || "Failed to dispatch deploy." });
      return;
    }
    setBanner({
      kind: data.dispatched || data.coalesced ? "ok" : "err",
      text: data.dispatched
        ? "Attested GitHub Actions build dispatched."
        : data.note || "Job logged, but GitHub dispatch did not execute.",
    });
    await loadDeploys();
  };

  const handleInviteUser = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBanner(null);
    const res = await fetch("/api/users", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: newEmail,
        displayName: newName,
        role: newRole,
        chapterCode: newChapter || null,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setBanner({ kind: "err", text: data.error || "Failed to invite user." });
      return;
    }
    setNewEmail("");
    setNewName("");
    setNewChapter("");
    setBanner({ kind: "ok", text: "User invited to GeoHive roster." });
    await loadUsers();
  };

  const handleUpdateUserStatus = async (id: string, status: UserStatus) => {
    const res = await fetch("/api/users", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id, status }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setBanner({ kind: "err", text: data.error || "Failed to update user." });
      return;
    }
    await loadUsers();
  };

  const handleToggleUserFeature = async (
    targetUser: Omit<DbUser, "firebase_uid" | "auth_providers">,
    feature: FeatureKey,
  ) => {
    const current = parseFeatureOverrides(targetUser.feature_overrides_json);
    const prev = current[feature];
    const next: Record<string, boolean> = { ...current };
    if (prev === undefined) next[feature] = true;
    else if (prev === true) next[feature] = false;
    else delete next[feature];

    const res = await fetch("/api/users", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: targetUser.id, featureOverrides: next }),
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      setBanner({ kind: "err", text: data.error || "Failed to update feature override." });
      return;
    }
    setBanner({ kind: "ok", text: `Updated surgical "${feature}" gate for ${targetUser.display_name}.` });
    await loadUsers();
  };

  const handleSignOut = async () => {
    await signOutGeoHive();
    window.location.href = "/login";
  };

  return (
    <div>
      <div
        className="card"
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "1rem",
          flexWrap: "wrap",
          marginBottom: "1.5rem",
        }}
      >
        <div>
          <span className="eyebrow" style={{ marginBottom: "0.35rem" }}>
            Signed In · {initialUser.role.replace("_", " ")}
            {initialUser.chapterCode ? ` (${initialUser.chapterCode.toUpperCase()})` : ""}
          </span>
          <h2 style={{ margin: 0, fontSize: "1.55rem" }}>{initialUser.displayName}</h2>
          <p className="mono" style={{ margin: 0, fontSize: "0.84rem" }}>
            {initialUser.email}
          </p>
        </div>

        <button type="button" onClick={handleSignOut} className="btn btn-ghost btn-sm">
          Sign Out
        </button>
      </div>

      {banner && (
        <div
          className={`notice ${banner.kind === "ok" ? "notice--ok" : "notice--err"}`}
          style={{ marginBottom: "1.25rem" }}
        >
          {banner.text}
        </div>
      )}

      <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginBottom: "1.5rem" }}>
        {visibleTabs.map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`btn btn-sm ${tab === key ? "btn-primary" : "btn-ghost"}`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "events" && caps.events && canManageAnyEvent && (
        <div className="grid-2" style={{ alignItems: "start" }}>
          <div className="card">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", flexWrap: "wrap", marginBottom: "1rem" }}>
              <h3 style={{ margin: 0 }}>Events ({events.length})</h3>
              <div style={{ display: "flex", gap: "0.4rem" }}>
                <button
                  type="button"
                  onClick={() => setEventsView("list")}
                  className={`btn btn-sm ${eventsView === "list" ? "btn-primary" : "btn-ghost"}`}
                >
                  List
                </button>
                <button
                  type="button"
                  onClick={() => setEventsView("calendar")}
                  className={`btn btn-sm ${eventsView === "calendar" ? "btn-primary" : "btn-ghost"}`}
                >
                  Calendar
                </button>
              </div>
            </div>

            {eventsView === "calendar" ? (
              <EventCalendar
                events={events}
                compact={true}
                onSelectEvent={(ev) => {
                  if (isCoreAdmin || (initialUser.chapterCode && ev.chapter_code === initialUser.chapterCode)) {
                    startEditEvent(ev);
                  }
                  handleInspectRegistrations(ev);
                }}
              />
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Event</th>
                      <th>Status</th>
                      <th>Seats</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {events.map((ev) => (
                      <tr key={ev.id}>
                        <td>
                          <strong>{ev.title}</strong>
                          <div className="mono" style={{ fontSize: "0.78rem", color: "var(--ink-soft)" }}>
                            /{ev.slug} · {ev.chapter_code ? ev.chapter_code.toUpperCase() : "GLOBAL"}
                          </div>
                        </td>
                        <td>
                          <span className={`tag ${ev.published ? "tag--ok" : "tag--warn"}`}>
                            {ev.published ? "published" : "draft"}
                          </span>
                        </td>
                        <td className="mono">
                          {ev.capacity ? `${ev.registered_count}/${ev.capacity}` : ev.registered_count}
                        </td>
                        <td>
                          <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
                            <a href={`/events/${ev.slug}`} className="btn btn-ghost btn-sm">
                              Public
                            </a>
                            {(isCoreAdmin || (initialUser.chapterCode && ev.chapter_code === initialUser.chapterCode)) && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => startEditEvent(ev)}
                                  className="btn btn-ghost btn-sm"
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleTogglePublish(ev)}
                                  className="btn btn-ghost btn-sm"
                                >
                                  {ev.published ? "Unpublish" : "Publish"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleInspectRegistrations(ev)}
                                  className="btn btn-primary btn-sm"
                                >
                                  Roster
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {selectedEvent && (
              <div style={{ marginTop: "1.5rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                  <h4 style={{ margin: 0 }}>Registrations: {selectedEvent.title}</h4>
                  <button type="button" onClick={exportRegistrationsCsv} className="btn btn-ghost btn-sm">
                    Export CSV
                  </button>
                </div>
                <div className="table-wrap" style={{ marginTop: "0.75rem" }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Participant</th>
                        <th>Status</th>
                        <th>Ticket / Email</th>
                        <th>Triage</th>
                      </tr>
                    </thead>
                    <tbody>
                      {registrations.length === 0 ? (
                        <tr>
                          <td colSpan={4}>No registrations yet.</td>
                        </tr>
                      ) : (
                        registrations.map((r) => (
                          <tr key={r.id}>
                            <td>
                              <strong>{r.full_name}</strong>
                              <div className="mono" style={{ fontSize: "0.78rem" }}>{r.email}</div>
                            </td>
                            <td>
                              <span
                                className={`tag ${
                                  r.status === "confirmed" || r.status === "checked_in"
                                    ? "tag--ok"
                                    : r.status === "cancelled"
                                      ? "tag--err"
                                      : "tag--warn"
                                }`}
                              >
                                {r.status}
                              </span>
                            </td>
                            <td className="mono" style={{ fontSize: "0.76rem" }}>
                              {r.ticket_code}
                              <div>
                                {r.email_delivery_status}
                                {r.email_provider_used ? ` (${r.email_provider_used})` : ""}
                              </div>
                            </td>
                            <td>
                              <div style={{ display: "flex", gap: "0.3rem", flexWrap: "wrap" }}>
                                {r.status !== "confirmed" && (
                                  <button
                                    type="button"
                                    className="btn btn-ghost btn-sm"
                                    onClick={() => handleTriageRegistration(r, { status: "confirmed" })}
                                  >
                                    Confirm
                                  </button>
                                )}
                                {r.status !== "checked_in" && (
                                  <button
                                    type="button"
                                    className="btn btn-ghost btn-sm"
                                    onClick={() => handleTriageRegistration(r, { status: "checked_in" })}
                                  >
                                    Check In
                                  </button>
                                )}
                                {r.status !== "cancelled" && (
                                  <button
                                    type="button"
                                    className="btn btn-ghost btn-sm"
                                    onClick={() => handleTriageRegistration(r, { status: "cancelled" })}
                                  >
                                    Cancel
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  onClick={() => handleTriageRegistration(r, { resendPass: true })}
                                >
                                  Resend Pass
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                <form onSubmit={handleBroadcast} className="card" style={{ marginTop: "1rem", background: "var(--stone)" }}>
                  <h4 style={{ marginTop: 0 }}>Broadcast Update / Reminder Email</h4>
                  <p style={{ fontSize: "0.84rem" }}>
                    Routed via Brevo / Resend (<code>mode=&quot;broadcast&quot;</code>) to protect{" "}
                    <code>igymyouth@gmail.com</code> from bulk limits.
                  </p>
                  <div className="grid-2">
                    <div className="field">
                      <label htmlFor="bc-aud">Audience</label>
                      <select
                        id="bc-aud"
                        value={bcAudience}
                        onChange={(e) => setBcAudience(e.target.value as "confirmed" | "all_active" | "waitlisted")}
                      >
                        <option value="confirmed">Confirmed &amp; Checked-In</option>
                        <option value="all_active">All Active (incl. Waitlist/Pending)</option>
                        <option value="waitlisted">Waitlisted Only</option>
                      </select>
                    </div>
                    <div className="field">
                      <label htmlFor="bc-sub">Subject *</label>
                      <input
                        id="bc-sub"
                        required
                        value={bcSubject}
                        onChange={(e) => setBcSubject(e.target.value)}
                        placeholder="Joining link & pre-reading"
                      />
                    </div>
                  </div>
                  <div className="field">
                    <label htmlFor="bc-msg">Message (Markdown) *</label>
                    <textarea
                      id="bc-msg"
                      required
                      value={bcMessageMd}
                      onChange={(e) => setBcMessageMd(e.target.value)}
                      placeholder="Session link, schedule reminders, or prep notes..."
                    />
                  </div>
                  <button type="submit" className="btn btn-primary btn-sm" disabled={bcSending}>
                    {bcSending ? "Sending..." : "Send Broadcast"}
                  </button>
                </form>
              </div>
            )}
          </div>

          {canManageAnyEvent ? (
            <form onSubmit={handleCreateEvent} className="card">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
                <h3 style={{ marginTop: 0 }}>
                  {editingSlug ? `Edit Event (/${editingSlug})` : "Schedule New Event"}
                </h3>
                {editingSlug && (
                  <button type="button" onClick={resetEventForm} className="btn btn-ghost btn-sm">
                    Cancel Edit
                  </button>
                )}
              </div>
              <div className="field">
                <label htmlFor="ev-title">Title *</label>
                <input
                  id="ev-title"
                  required
                  value={evTitle}
                  onChange={(e) => setEvTitle(e.target.value)}
                  placeholder="e.g. Himalayan Field Geology Webinar"
                />
              </div>
              <div className="grid-2">
                <div className="field">
                  <label htmlFor="ev-slug">Slug {editingSlug ? "(locked)" : "(optional)"}</label>
                  <input
                    id="ev-slug"
                    disabled={Boolean(editingSlug)}
                    value={evSlug}
                    onChange={(e) => setEvSlug(e.target.value)}
                    placeholder="auto-from-title"
                  />
                </div>
                <div className="field">
                  <label htmlFor="ev-type">Type</label>
                  <select
                    id="ev-type"
                    value={evType}
                    onChange={(e) => setEvType(e.target.value as EventRecord["event_type"])}
                  >
                    <option value="workshop">Workshop</option>
                    <option value="webinar">Webinar</option>
                    <option value="outreach">Outreach</option>
                    <option value="fieldtrip">Fieldtrip</option>
                    <option value="flagship">Flagship</option>
                  </select>
                </div>
              </div>
              <div className="grid-2">
                <div className="field">
                  <label htmlFor="ev-chapter">Chapter ISO-2 (blank = global)</label>
                  <input
                    id="ev-chapter"
                    value={isCoreAdmin ? evChapter : initialUser.chapterCode || ""}
                    disabled={!isCoreAdmin}
                    onChange={(e) => setEvChapter(e.target.value)}
                    placeholder="in, ca, gb..."
                  />
                </div>
                <div className="field">
                  <label htmlFor="ev-mode">Registration Mode</label>
                  <select
                    id="ev-mode"
                    value={evRegMode}
                    onChange={(e) => setEvRegMode(e.target.value as EventRecord["registration_mode"])}
                  >
                    <option value="open">Open (Auto-confirm)</option>
                    <option value="approval">Approval Required</option>
                    <option value="closed">Closed</option>
                    <option value="external">External Link</option>
                  </select>
                </div>
              </div>
              <div className="grid-2">
                <div className="field">
                  <label htmlFor="ev-start">Starts At *</label>
                  <input
                    id="ev-start"
                    type="datetime-local"
                    required
                    value={evStartsAt}
                    onChange={(e) => setEvStartsAt(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="ev-end">Ends At (optional)</label>
                  <input
                    id="ev-end"
                    type="datetime-local"
                    value={evEndsAt}
                    onChange={(e) => setEvEndsAt(e.target.value)}
                  />
                </div>
              </div>
              <div className="grid-3">
                <div className="field">
                  <label htmlFor="ev-tz">Timezone</label>
                  <input
                    id="ev-tz"
                    value={evTimezone}
                    onChange={(e) => setEvTimezone(e.target.value)}
                    placeholder="UTC"
                  />
                </div>
                <div className="field">
                  <label htmlFor="ev-cap">Capacity</label>
                  <input
                    id="ev-cap"
                    type="number"
                    min={1}
                    value={evCapacity}
                    onChange={(e) => setEvCapacity(e.target.value)}
                    placeholder="Unlimited"
                  />
                </div>
                <div className="field">
                  <label htmlFor="ev-loc">Location</label>
                  <input
                    id="ev-loc"
                    value={evLocation}
                    onChange={(e) => setEvLocation(e.target.value)}
                  />
                </div>
              </div>
              <div className="field">
                <label htmlFor="ev-sum">Summary</label>
                <textarea
                  id="ev-sum"
                  value={evSummary}
                  onChange={(e) => setEvSummary(e.target.value)}
                  placeholder="Short description shown on the public event directory"
                />
              </div>
              <div className="field">
                <label htmlFor="ev-desc">Detailed Description (Markdown)</label>
                <textarea
                  id="ev-desc"
                  value={evDescriptionMd}
                  onChange={(e) => setEvDescriptionMd(e.target.value)}
                  placeholder="Schedule agenda, speakers, prerequisites (- bullet lists supported)"
                />
              </div>
              <div style={{ display: "flex", gap: "1.25rem", flexWrap: "wrap", marginBottom: "1rem" }}>
                <label style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
                  <input
                    type="checkbox"
                    checked={evIsVirtual}
                    onChange={(e) => setEvIsVirtual(e.target.checked)}
                  />
                  Virtual event
                </label>
                <label style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
                  <input
                    type="checkbox"
                    checked={evPublished}
                    onChange={(e) => setEvPublished(e.target.checked)}
                  />
                  Published to /events
                </label>
              </div>
              <button type="submit" className="btn btn-primary">
                {editingSlug ? "Save Event Changes" : "Create Event"}
              </button>
            </form>
          ) : (
            <div className="card">
              <h3 style={{ marginTop: 0 }}>Member View</h3>
              <p>
                Your current role is <strong>member</strong>. Ask a Core Admin to upgrade you to{" "}
                <strong>chapter_coordinator</strong> to schedule chapter events.
              </p>
            </div>
          )}
        </div>
      )}

      {tab === "configs" && (
        <div className="grid-2" style={{ alignItems: "start" }}>
          <div className="card">
            <h3 style={{ marginTop: 0 }}>Stored Config Keys</h3>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Key</th>
                    <th>Scope</th>
                    <th>Ver</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {configs.map((c) => (
                    <tr key={c.key}>
                      <td>
                        <strong className="mono">{c.key}</strong>
                        <div style={{ fontSize: "0.8rem", color: "var(--ink-soft)" }}>{c.description}</div>
                      </td>
                      <td className="mono">{c.scope}</td>
                      <td className="mono">v{c.version}</td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => {
                            setCfgKey(c.key);
                            setCfgScope(c.scope);
                            setCfgJson(JSON.stringify(JSON.parse(c.value_json), null, 2));
                            setCfgDesc(c.description);
                            setCfgVersion(c.version);
                          }}
                        >
                          Load
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <form onSubmit={handleSaveConfig} className="card">
            <h3 style={{ marginTop: 0 }}>
              {isCoreAdmin ? "Edit / Create Config" : "Config Inspector (Read-Only)"}
            </h3>
            <div className="grid-2">
              <div className="field">
                <label htmlFor="cfg-key">Config Key</label>
                <input
                  id="cfg-key"
                  required
                  disabled={!isCoreAdmin}
                  value={cfgKey}
                  onChange={(e) => {
                    setCfgKey(e.target.value);
                    setCfgVersion(undefined);
                  }}
                  placeholder="igymweb.feature_flags"
                />
              </div>
              <div className="field">
                <label htmlFor="cfg-scope">Scope</label>
                <select
                  id="cfg-scope"
                  disabled={!isCoreAdmin}
                  value={cfgScope}
                  onChange={(e) => setCfgScope(e.target.value as CmsConfigRecord["scope"])}
                >
                  <option value="igymweb">igymweb</option>
                  <option value="geohive">geohive</option>
                  <option value="global">global</option>
                </select>
              </div>
            </div>
            <div className="field">
              <label htmlFor="cfg-desc">Description</label>
              <input
                id="cfg-desc"
                disabled={!isCoreAdmin}
                value={cfgDesc}
                onChange={(e) => setCfgDesc(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="cfg-json">JSON Payload</label>
              <textarea
                id="cfg-json"
                className="mono"
                style={{ minHeight: "180px", fontSize: "0.85rem" }}
                disabled={!isCoreAdmin}
                value={cfgJson}
                onChange={(e) => setCfgJson(e.target.value)}
              />
            </div>
            {isCoreAdmin && (
              <button type="submit" className="btn btn-primary">
                Save Config
              </button>
            )}
          </form>
        </div>
      )}

      {tab === "deploys" && (
        <div className="grid-2" style={{ alignItems: "start" }}>
          <form onSubmit={handleTriggerDeploy} className="card">
            <h3 style={{ marginTop: 0 }}>Trigger Attested igymweb Build</h3>
            <p style={{ fontSize: "0.9rem" }}>
              Executed by <strong>IGYM Bot</strong> on GitHub Actions, attested in D1 &amp; commit metadata to{" "}
              <span className="mono">
                {initialUser.displayName} &lt;{initialUser.email}&gt;
              </span>
              .
            </p>
            <div className="field">
              <label htmlFor="dep-wf">Target Workflow</label>
              <input
                id="dep-wf"
                value={deployWorkflow}
                onChange={(e) => setDeployWorkflow(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="dep-sum">Build Summary</label>
              <textarea
                id="dep-sum"
                required
                value={deploySummary}
                onChange={(e) => setDeploySummary(e.target.value)}
              />
            </div>
            <button type="submit" className="btn btn-primary" disabled={!canManageAnyEvent}>
              Dispatch Build
            </button>
          </form>

          <div className="card">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", flexWrap: "wrap", marginBottom: "0.75rem" }}>
              <h3 style={{ margin: 0 }}>Recent Attested Jobs</h3>
              {publishState && (
                <span className={`tag ${publishState.status === "building" ? "tag--warn" : "tag--ok"} mono`}>
                  lock: {publishState.status}{publishState.dirty ? " (dirty)" : ""}
                </span>
              )}
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Job</th>
                    <th>Initiated By</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {jobs.length === 0 ? (
                    <tr>
                      <td colSpan={3}>No deploy jobs yet.</td>
                    </tr>
                  ) : (
                    jobs.map((j) => (
                      <tr key={j.id}>
                        <td>
                          <strong>{j.summary}</strong>
                          <div className="mono" style={{ fontSize: "0.76rem" }}>
                            {j.workflow_file} @ {j.target_branch}
                          </div>
                          {(j.commit_sha || j.github_run_id) && (
                            <div className="mono" style={{ fontSize: "0.74rem", color: "var(--ink-soft)" }}>
                              {j.commit_sha ? `sha: ${j.commit_sha.slice(0, 7)} ` : ""}
                              {j.github_run_id ? `run: #${j.github_run_id}` : ""}
                            </div>
                          )}
                          {j.error_message && (
                            <div style={{ color: "var(--err)", fontSize: "0.78rem" }}>{j.error_message}</div>
                          )}
                        </td>
                        <td>
                          {j.initiated_by_name}
                          <div className="mono" style={{ fontSize: "0.76rem" }}>{j.initiated_by_email}</div>
                        </td>
                        <td>
                          <span
                            className={`tag ${
                              j.status === "dispatched" || j.status === "succeeded"
                                ? "tag--ok"
                                : j.status === "failed"
                                  ? "tag--err"
                                  : "tag--warn"
                            }`}
                          >
                            {j.status}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === "users" && isCoreAdmin && (
        <div className="grid-2" style={{ alignItems: "start" }}>
          <div className="card">
            <h3 style={{ marginTop: 0 }}>Internal Roster ({users.length})</h3>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Member</th>
                    <th>Role</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((u) => {
                    const overrides = parseFeatureOverrides(u.feature_overrides_json);
                    return (
                      <tr key={u.id}>
                        <td>
                          <strong>{u.display_name}</strong>
                          <div className="mono" style={{ fontSize: "0.78rem" }}>{u.email}</div>
                          <div style={{ display: "flex", gap: "0.25rem", flexWrap: "wrap", marginTop: "0.35rem" }}>
                            {SURGICAL_FEATURE_KEYS.map((fk) => {
                              const ov = overrides[fk];
                              return (
                                <button
                                  key={fk}
                                  type="button"
                                  title={`Click to cycle ${fk}: auto -> on -> off`}
                                  onClick={() => handleToggleUserFeature(u, fk)}
                                  className={`tag mono ${ov === true ? "tag--ok" : ov === false ? "tag--err" : ""}`}
                                  style={{ cursor: "pointer", fontSize: "0.68rem", border: "1px solid var(--line)" }}
                                >
                                  {fk}:{ov === true ? "on" : ov === false ? "off" : "auto"}
                                </button>
                              );
                            })}
                          </div>
                        </td>
                        <td className="mono">
                          {u.role}
                          {u.chapter_code ? ` (${u.chapter_code})` : ""}
                        </td>
                        <td>
                          <span className={`tag ${u.status === "active" ? "tag--ok" : "tag--warn"}`}>
                            {u.status}
                          </span>
                        </td>
                        <td>
                          {u.id !== initialUser.id && (
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() =>
                                handleUpdateUserStatus(u.id, u.status === "suspended" ? "active" : "suspended")
                              }
                            >
                              {u.status === "suspended" ? "Restore" : "Suspend"}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <form onSubmit={handleInviteUser} className="card">
            <h3 style={{ marginTop: 0 }}>Invite Member / Coordinator</h3>
            <div className="field">
              <label htmlFor="usr-email">Email *</label>
              <input
                id="usr-email"
                type="email"
                required
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="usr-name">Display Name *</label>
              <input
                id="usr-name"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
              />
            </div>
            <div className="grid-2">
              <div className="field">
                <label htmlFor="usr-role">Role</label>
                <select
                  id="usr-role"
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as UserRole)}
                >
                  <option value="core_admin">Core Admin</option>
                  <option value="chapter_coordinator">Chapter Coordinator</option>
                  <option value="member">Member</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="usr-chap">Chapter ISO-2</label>
                <input
                  id="usr-chap"
                  value={newChapter}
                  onChange={(e) => setNewChapter(e.target.value)}
                  placeholder="ca, in, gb..."
                />
              </div>
            </div>
            <button type="submit" className="btn btn-primary">
              Add to Allowlist
            </button>
          </form>
        </div>
      )}

      {tab === "chapters" && caps.cms && canManageAnyEvent && (
        <ChaptersPanel user={initialUser} onBanner={setBanner} />
      )}

      {tab === "tlm" && caps.tlm && canManageAnyEvent && (
        <TlmManagerPanel user={initialUser} events={events} onBanner={setBanner} />
      )}

      {tab === "media" && caps.media && canManageAnyEvent && (
        <MediaLibraryPanel user={initialUser} onBanner={setBanner} />
      )}

      {tab === "expenses" && caps.expenses && (
        <FinancePanel user={initialUser} onBanner={setBanner} />
      )}

      {tab === "igymweb" && caps.applications && (
        <ApplicationsBridgePanel user={initialUser} onBanner={setBanner} />
      )}

      {tab === "profile" && caps.profile && (
        <MemberProfilePanel user={initialUser} onBanner={setBanner} />
      )}
    </div>
  );
}
