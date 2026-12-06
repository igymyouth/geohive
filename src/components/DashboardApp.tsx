import { useCallback, useEffect, useState } from "react";
import { signOutGeoHive } from "../lib/firebase-client";
import type {
  CmsConfigRecord,
  DbUser,
  DeployJobRecord,
  EventRecord,
  RegistrationRecord,
  SessionUser,
  UserRole,
  UserStatus,
} from "../lib/types";

interface Props {
  initialUser: SessionUser;
}

type TabKey = "events" | "configs" | "deploys" | "users" | "igymweb";

export default function DashboardApp({ initialUser }: Props) {
  const isCoreAdmin = initialUser.role === "core_admin";
  const canManageAnyEvent = isCoreAdmin || initialUser.role === "chapter_coordinator";

  const [tab, setTab] = useState<TabKey>("events");
  const [banner, setBanner] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  // Events state
  const [events, setEvents] = useState<EventRecord[]>([]);
  const [selectedEvent, setSelectedEvent] = useState<EventRecord | null>(null);
  const [registrations, setRegistrations] = useState<RegistrationRecord[]>([]);
  const [evTitle, setEvTitle] = useState("");
  const [evSlug, setEvSlug] = useState("");
  const [evType, setEvType] = useState<EventRecord["event_type"]>("workshop");
  const [evChapter, setEvChapter] = useState(initialUser.chapterCode || "");
  const [evLocation, setEvLocation] = useState("Online");
  const [evStartsAt, setEvStartsAt] = useState("2026-12-28T15:00");
  const [evCapacity, setEvCapacity] = useState("100");
  const [evSummary, setEvSummary] = useState("");
  const [evPublished, setEvPublished] = useState(true);

  // Configs state
  const [configs, setConfigs] = useState<CmsConfigRecord[]>([]);
  const [cfgKey, setCfgKey] = useState("");
  const [cfgScope, setCfgScope] = useState<CmsConfigRecord["scope"]>("igymweb");
  const [cfgJson, setCfgJson] = useState("{}");
  const [cfgDesc, setCfgDesc] = useState("");
  const [cfgVersion, setCfgVersion] = useState<number | undefined>(undefined);

  // Deploys state
  const [jobs, setJobs] = useState<DeployJobRecord[]>([]);
  const [deploySummary, setDeploySummary] = useState("Sync GeoHive event/chapter updates to igymweb");
  const [deployWorkflow, setDeployWorkflow] = useState("sheet-sync-deploy.yml");

  // Users state
  const [users, setUsers] = useState<Omit<DbUser, "firebase_uid" | "auth_providers">[]>([]);
  const [newEmail, setNewEmail] = useState("");
  const [newName, setNewName] = useState("");
  const [newRole, setNewRole] = useState<UserRole>("chapter_coordinator");
  const [newChapter, setNewChapter] = useState("");

  // igymweb Firestore state
  const [fsCollection, setFsCollection] = useState<"Applications" | "Chapters">(
    isCoreAdmin ? "Applications" : "Chapters",
  );
  const [fsDocs, setFsDocs] = useState<Array<{ id: string; data: Record<string, unknown> }>>([]);
  const [fsNote, setFsNote] = useState("");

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
      const data = (await res.json()) as { jobs: DeployJobRecord[] };
      setJobs(data.jobs || []);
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

  const loadFirestore = useCallback(async (col: "Applications" | "Chapters") => {
    const res = await fetch(`/api/igymweb/applications?collection=${encodeURIComponent(col)}`);
    const data = (await res.json().catch(() => ({}))) as {
      documents?: Array<{ id: string; data: Record<string, unknown> }>;
      note?: string;
      error?: string;
    };
    setFsDocs(data.documents || []);
    setFsNote(data.error || data.note || "");
  }, []);

  useEffect(() => {
    loadEvents();
    loadConfigs();
    loadDeploys();
    loadUsers();
  }, [loadEvents, loadConfigs, loadDeploys, loadUsers]);

  useEffect(() => {
    if (tab === "igymweb") {
      loadFirestore(fsCollection);
    }
  }, [tab, fsCollection, loadFirestore]);

  const handleCreateEvent = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBanner(null);
    const res = await fetch("/api/events", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: evTitle,
        slug: evSlug || undefined,
        eventType: evType,
        chapterCode: isCoreAdmin ? evChapter || null : initialUser.chapterCode,
        locationText: evLocation,
        startsAt: evStartsAt,
        capacity: evCapacity ? Number(evCapacity) : null,
        summary: evSummary,
        published: evPublished,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setBanner({ kind: "err", text: data.error || "Failed to create event." });
      return;
    }
    setEvTitle("");
    setEvSlug("");
    setEvSummary("");
    setBanner({ kind: "ok", text: "Event created." });
    await loadEvents();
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
      note?: string;
      error?: string;
    };
    if (!res.ok) {
      setBanner({ kind: "err", text: data.error || "Failed to dispatch deploy." });
      return;
    }
    setBanner({
      kind: data.dispatched ? "ok" : "err",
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
        {(
          [
            ["events", "Events & Registration"],
            ["configs", "Config & Flags"],
            ["deploys", "Attested Deploys"],
            ...(isCoreAdmin ? ([["users", "RBAC Roster"]] as Array<[TabKey, string]>) : []),
            ...(canManageAnyEvent ? ([["igymweb", "igymweb Bridge"]] as Array<[TabKey, string]>) : []),
          ] as Array<[TabKey, string]>
        ).map(([key, label]) => (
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

      {tab === "events" && (
        <div className="grid-2" style={{ alignItems: "start" }}>
          <div className="card">
            <h3 style={{ marginTop: 0 }}>Events ({events.length})</h3>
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

            {selectedEvent && (
              <div style={{ marginTop: "1.5rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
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
                        <th>Ticket</th>
                        <th>Email</th>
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
                              <span className="tag">{r.status}</span>
                            </td>
                            <td className="mono">{r.ticket_code}</td>
                            <td className="mono" style={{ fontSize: "0.78rem" }}>
                              {r.email_delivery_status}
                              {r.email_provider_used ? ` (${r.email_provider_used})` : ""}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          {canManageAnyEvent ? (
            <form onSubmit={handleCreateEvent} className="card">
              <h3 style={{ marginTop: 0 }}>Schedule New Event</h3>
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
                  <label htmlFor="ev-slug">Slug (optional)</label>
                  <input
                    id="ev-slug"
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
                  <label htmlFor="ev-cap">Capacity (blank = unlimited)</label>
                  <input
                    id="ev-cap"
                    type="number"
                    min={1}
                    value={evCapacity}
                    onChange={(e) => setEvCapacity(e.target.value)}
                  />
                </div>
              </div>
              <div className="grid-2">
                <div className="field">
                  <label htmlFor="ev-start">Starts At (UTC)</label>
                  <input
                    id="ev-start"
                    type="datetime-local"
                    required
                    value={evStartsAt}
                    onChange={(e) => setEvStartsAt(e.target.value)}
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
              <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "1rem" }}>
                <input
                  type="checkbox"
                  checked={evPublished}
                  onChange={(e) => setEvPublished(e.target.checked)}
                />
                Publish immediately to /events
              </label>
              <button type="submit" className="btn btn-primary">
                Create Event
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
            <h3 style={{ marginTop: 0 }}>Recent Attested Jobs</h3>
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
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td>
                        <strong>{u.display_name}</strong>
                        <div className="mono" style={{ fontSize: "0.78rem" }}>{u.email}</div>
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
                  ))}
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

      {tab === "igymweb" && canManageAnyEvent && (
        <div className="card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "1rem", flexWrap: "wrap" }}>
            <h3 style={{ margin: 0 }}>igymweb Firestore Inspector ({fsCollection})</h3>
            <div style={{ display: "flex", gap: "0.5rem" }}>
              {isCoreAdmin && (
                <button
                  type="button"
                  onClick={() => setFsCollection("Applications")}
                  className={`btn btn-sm ${fsCollection === "Applications" ? "btn-primary" : "btn-ghost"}`}
                >
                  Applications
                </button>
              )}
              <button
                type="button"
                onClick={() => setFsCollection("Chapters")}
                className={`btn btn-sm ${fsCollection === "Chapters" ? "btn-primary" : "btn-ghost"}`}
              >
                Chapters
              </button>
            </div>
          </div>

          {fsNote && (
            <div className="notice" style={{ marginTop: "1rem" }}>
              {fsNote}
            </div>
          )}

          <div className="table-wrap" style={{ marginTop: "1rem" }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Document ID</th>
                  <th>Data Preview</th>
                </tr>
              </thead>
              <tbody>
                {fsDocs.length === 0 ? (
                  <tr>
                    <td colSpan={2}>No documents loaded.</td>
                  </tr>
                ) : (
                  fsDocs.map((d) => (
                    <tr key={d.id}>
                      <td className="mono">{d.id}</td>
                      <td>
                        <pre className="mono" style={{ margin: 0, fontSize: "0.78rem", whiteSpace: "pre-wrap" }}>
                          {JSON.stringify(d.data, null, 2)}
                        </pre>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
