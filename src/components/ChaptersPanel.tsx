import { useCallback, useEffect, useState } from "react";
import NormalPagesCmsPanel from "./NormalPagesCmsPanel";
import type {
  ChapterMemberRecord,
  ChapterRecord,
  DbUser,
  OutreachItemRecord,
  PastEventRecord,
  SessionUser,
} from "../lib/types";

interface Props {
  user: SessionUser;
  onBanner: (b: { kind: "ok" | "err"; text: string }) => void;
}

export default function ChaptersPanel({ user, onBanner }: Props) {
  const isCoreAdmin = user.role === "core_admin";
  const [chapters, setChapters] = useState<Array<ChapterRecord & { member_count: number }>>([]);
  const [selectedCode, setSelectedCode] = useState(user.chapterCode || "");
  const [members, setMembers] = useState<ChapterMemberRecord[]>([]);
  const [outreach, setOutreach] = useState<OutreachItemRecord[]>([]);
  const [pastEvents, setPastEvents] = useState<PastEventRecord[]>([]);
  const [rosterUsers, setRosterUsers] = useState<DbUser[]>([]);

  // Chapter create/edit
  const [chCode, setChCode] = useState("");
  const [chName, setChName] = useState("");
  const [chFlag, setChFlag] = useState("");
  const [showcaseHtml, setShowcaseHtml] = useState("");

  // Member add/edit
  const [editingMemberId, setEditingMemberId] = useState<string | null>(null);
  const [memName, setMemName] = useState("");
  const [memRole, setMemRole] = useState("Youth Leader");
  const [memSlug, setMemSlug] = useState("");
  const [memUserId, setMemUserId] = useState("");
  const [memInstitution, setMemInstitution] = useState("");
  const [memBio, setMemBio] = useState("");
  const [memContact, setMemContact] = useState("");
  const [memLead, setMemLead] = useState(false);

  // CMS Outreach / Past Event
  const [editingCmsId, setEditingCmsId] = useState<string | null>(null);
  const [cmsKind, setCmsKind] = useState<"outreach" | "past_event">("outreach");
  const [cmsTitle, setCmsTitle] = useState("");
  const [cmsDateLabel, setCmsDateLabel] = useState("");
  const [cmsSummary, setCmsSummary] = useState("");

  const loadChapters = useCallback(async () => {
    const res = await fetch("/api/chapters");
    if (res.ok) {
      const data = (await res.json()) as { chapters: Array<ChapterRecord & { member_count: number }> };
      setChapters(data.chapters || []);
      if (!selectedCode && data.chapters?.[0]?.code) {
        setSelectedCode(user.chapterCode || data.chapters[0].code);
      }
    }
  }, [selectedCode, user.chapterCode]);

  const loadMembers = useCallback(async (code: string) => {
    if (!code) return;
    const res = await fetch(`/api/chapters/${encodeURIComponent(code)}/members`);
    if (res.ok) {
      const data = (await res.json()) as { members: ChapterMemberRecord[] };
      setMembers(data.members || []);
    }
  }, []);

  const loadCms = useCallback(async () => {
    const res = await fetch("/api/cms/content");
    if (res.ok) {
      const data = (await res.json()) as {
        outreach: OutreachItemRecord[];
        pastEvents: PastEventRecord[];
      };
      setOutreach(data.outreach || []);
      setPastEvents(data.pastEvents || []);
    }
  }, []);

  useEffect(() => {
    loadChapters();
    loadCms();
    if (isCoreAdmin) {
      fetch("/api/users")
        .then((r) => (r.ok ? r.json() : { users: [] }))
        .then((d: unknown) => setRosterUsers(((d as { users?: DbUser[] }).users) || []))
        .catch(() => {});
    }
  }, [loadChapters, loadCms, isCoreAdmin]);

  useEffect(() => {
    if (selectedCode) {
      loadMembers(selectedCode);
      const ch = chapters.find((c) => c.code === selectedCode);
      setShowcaseHtml(ch?.custom_html || "");
    }
  }, [selectedCode, chapters, loadMembers]);

  const handleSaveShowcase = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!selectedCode) return;
    const res = await fetch("/api/chapters", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: selectedCode, customHtml: showcaseHtml }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      onBanner({ kind: "err", text: data.error || "Failed to save chapter showcase." });
      return;
    }
    onBanner({ kind: "ok", text: `Saved showcase HTML for ${selectedCode.toUpperCase()}.` });
    await loadChapters();
  };

  const handleImportFirestore = async () => {
    const res = await fetch("/api/chapters?action=import_firestore", { method: "POST" });
    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      chaptersImported?: number;
      membersImported?: number;
    };
    if (!res.ok) {
      onBanner({ kind: "err", text: data.error || "Import failed." });
      return;
    }
    onBanner({
      kind: "ok",
      text: `Imported ${data.chaptersImported ?? 0} chapter(s) and ${data.membersImported ?? 0} new member(s) from Firestore.`,
    });
    await loadChapters();
    if (selectedCode) await loadMembers(selectedCode);
  };

  const handleCreateChapter = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    const res = await fetch("/api/chapters", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: chCode, name: chName, flag: chFlag }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string; chapter?: ChapterRecord };
    if (!res.ok) {
      onBanner({ kind: "err", text: data.error || "Failed to save chapter." });
      return;
    }
    setChCode("");
    setChName("");
    setChFlag("");
    if (data.chapter?.code) setSelectedCode(data.chapter.code);
    onBanner({ kind: "ok", text: "Chapter saved." });
    await loadChapters();
  };

  const startEditMember = (m: ChapterMemberRecord) => {
    setEditingMemberId(m.id);
    setMemName(m.full_name);
    setMemRole(m.role_title);
    setMemSlug(m.slug || "");
    setMemUserId(m.user_id || "");
    setMemInstitution(m.institution || "");
    setMemBio(m.bio || "");
    setMemContact(m.contact || "");
    setMemLead(m.is_lead === 1);
  };

  const resetMemberForm = () => {
    setEditingMemberId(null);
    setMemName("");
    setMemRole("Youth Leader");
    setMemSlug("");
    setMemUserId("");
    setMemInstitution("");
    setMemBio("");
    setMemContact("");
    setMemLead(false);
  };

  const handleAddOrUpdateMember = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!selectedCode) return;
    const res = await fetch(`/api/chapters/${encodeURIComponent(selectedCode)}/members`, {
      method: editingMemberId ? "PATCH" : "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ...(editingMemberId ? { id: editingMemberId } : {}),
        fullName: memName,
        roleTitle: memRole,
        slug: memSlug || undefined,
        ...(isCoreAdmin ? { userId: memUserId || null } : {}),
        institution: memInstitution,
        bio: memBio,
        contact: memContact,
        isLead: memLead,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      onBanner({ kind: "err", text: data.error || "Failed to save member." });
      return;
    }
    const wasEdit = Boolean(editingMemberId);
    resetMemberForm();
    onBanner({ kind: "ok", text: `${wasEdit ? "Updated" : "Added"} member in ${selectedCode.toUpperCase()}.` });
    await loadMembers(selectedCode);
    await loadChapters();
  };

  const handleDeleteMember = async (id: string) => {
    if (!selectedCode) return;
    const res = await fetch(
      `/api/chapters/${encodeURIComponent(selectedCode)}/members?id=${encodeURIComponent(id)}`,
      { method: "DELETE" },
    );
    if (res.ok) {
      await loadMembers(selectedCode);
      await loadChapters();
    }
  };

  const handleSaveCms = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    const res = await fetch("/api/cms/content", {
      method: editingCmsId ? "PATCH" : "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ...(editingCmsId ? { id: editingCmsId } : {}),
        kind: cmsKind,
        chapterCode: isCoreAdmin ? selectedCode || null : user.chapterCode,
        title: cmsTitle,
        dateLabel: cmsDateLabel,
        yearLabel: cmsDateLabel,
        summary: cmsSummary,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      onBanner({ kind: "err", text: data.error || "Failed to save CMS item." });
      return;
    }
    setEditingCmsId(null);
    setCmsTitle("");
    setCmsDateLabel("");
    setCmsSummary("");
    onBanner({ kind: "ok", text: "Saved CMS entry." });
    await loadCms();
  };

  const canEditSelected =
    isCoreAdmin || (user.chapterCode && selectedCode.toLowerCase() === user.chapterCode.toLowerCase());

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.5rem" }}>
      <div className="grid-2" style={{ alignItems: "start" }}>
        <div className="card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", flexWrap: "wrap", marginBottom: "1rem" }}>
            <h3 style={{ margin: 0 }}>Public Chapters ({chapters.length})</h3>
            {isCoreAdmin && (
              <button type="button" onClick={handleImportFirestore} className="btn btn-ghost btn-sm">
                Import from igymweb Firestore
              </button>
            )}
          </div>

          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Chapter</th>
                  <th>Members</th>
                  <th>Select</th>
                </tr>
              </thead>
              <tbody>
                {chapters.length === 0 ? (
                  <tr>
                    <td colSpan={3}>No chapters in GeoHive D1 yet. Add one or import from Firestore.</td>
                  </tr>
                ) : (
                  chapters.map((c) => (
                    <tr key={c.code}>
                      <td>
                        <strong>
                          {c.flag ? `${c.flag} ` : ""}
                          {c.name}
                        </strong>{" "}
                        <span className="mono tag">{c.code.toUpperCase()}</span>
                      </td>
                      <td className="mono">{c.member_count}</td>
                      <td>
                        <button
                          type="button"
                          onClick={() => setSelectedCode(c.code)}
                          className={`btn btn-sm ${selectedCode === c.code ? "btn-primary" : "btn-ghost"}`}
                        >
                          Members
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {isCoreAdmin && (
            <form onSubmit={handleCreateChapter} className="card" style={{ marginTop: "1rem", background: "var(--stone)" }}>
              <h4 style={{ marginTop: 0 }}>Add / Update Chapter</h4>
              <div className="grid-3">
                <div className="field">
                  <label htmlFor="ch-code">ISO-2 *</label>
                  <input
                    id="ch-code"
                    required
                    maxLength={2}
                    value={chCode}
                    onChange={(e) => setChCode(e.target.value)}
                    placeholder="in"
                  />
                </div>
                <div className="field">
                  <label htmlFor="ch-name">Country Name *</label>
                  <input
                    id="ch-name"
                    required
                    value={chName}
                    onChange={(e) => setChName(e.target.value)}
                    placeholder="India"
                  />
                </div>
                <div className="field">
                  <label htmlFor="ch-flag">Flag Emoji</label>
                  <input
                    id="ch-flag"
                    value={chFlag}
                    onChange={(e) => setChFlag(e.target.value)}
                    placeholder="🇮🇳"
                  />
                </div>
              </div>
              <button type="submit" className="btn btn-primary btn-sm">
                Save Chapter
              </button>
            </form>
          )}
        </div>

        <div className="card">
          <h3 style={{ marginTop: 0 }}>
            Members List {selectedCode ? `— ${selectedCode.toUpperCase()}` : ""}
          </h3>
          {selectedCode ? (
            <>
              <div className="table-wrap" style={{ marginBottom: "1rem" }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Name &amp; Role</th>
                      <th>Contact / Bio</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {members.length === 0 ? (
                      <tr>
                        <td colSpan={3}>No members listed in this chapter yet.</td>
                      </tr>
                    ) : (
                      members.map((m) => (
                        <tr key={m.id}>
                          <td>
                            <strong>{m.full_name}</strong>
                            <div className="mono" style={{ fontSize: "0.76rem", color: "var(--rust)" }}>
                              {m.role_title} {m.is_lead ? "· LEAD" : ""}
                            </div>
                            <div className="mono" style={{ fontSize: "0.73rem", color: "var(--ink-soft)" }}>
                              {m.slug && (
                                <a href={`/members/${encodeURIComponent(m.slug)}`} target="_blank" rel="noopener noreferrer">
                                  /members/{m.slug}
                                </a>
                              )}
                              {m.user_id ? " · user linked" : ""}
                            </div>
                          </td>
                          <td style={{ fontSize: "0.85rem" }}>
                            {m.institution && <div><em>{m.institution}</em></div>}
                            {m.contact && <div className="mono">{m.contact}</div>}
                            {m.bio}
                          </td>
                          <td>
                            {canEditSelected && (
                              <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  onClick={() => startEditMember(m)}
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  onClick={() => handleDeleteMember(m.id)}
                                >
                                  Remove
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {canEditSelected && (
                <form onSubmit={handleAddOrUpdateMember} className="card" style={{ background: "var(--stone)" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
                    <h4 style={{ marginTop: 0 }}>
                      {editingMemberId ? "Edit Chapter Member & Profile Link" : "Add Public Chapter Member"}
                    </h4>
                    {editingMemberId && (
                      <button type="button" className="btn btn-ghost btn-sm" onClick={resetMemberForm}>
                        Cancel Edit
                      </button>
                    )}
                  </div>
                  <div className="grid-2">
                    <div className="field">
                      <label htmlFor="mem-name">Full Name *</label>
                      <input
                        id="mem-name"
                        required
                        value={memName}
                        onChange={(e) => setMemName(e.target.value)}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="mem-role">Role Title</label>
                      <input
                        id="mem-role"
                        value={memRole}
                        onChange={(e) => setMemRole(e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="grid-2">
                    <div className="field">
                      <label htmlFor="mem-slug">Personal Page Slug (auto if blank)</label>
                      <input
                        id="mem-slug"
                        value={memSlug}
                        onChange={(e) => setMemSlug(e.target.value)}
                        placeholder="in-aarav-sharma"
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="mem-inst">Institution</label>
                      <input
                        id="mem-inst"
                        value={memInstitution}
                        onChange={(e) => setMemInstitution(e.target.value)}
                        placeholder="School or university"
                      />
                    </div>
                  </div>
                  {isCoreAdmin && (
                    <div className="field">
                      <label htmlFor="mem-uid">Correlated GeoHive User (self-edit owner)</label>
                      <select
                        id="mem-uid"
                        value={memUserId}
                        onChange={(e) => setMemUserId(e.target.value)}
                      >
                        <option value="">-- Unlinked --</option>
                        {rosterUsers.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.display_name} ({u.email}) [{u.role}]
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  <div className="field">
                    <label htmlFor="mem-contact">Contact / Email (for correlation)</label>
                    <input
                      id="mem-contact"
                      value={memContact}
                      onChange={(e) => setMemContact(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="mem-bio">Short Bio (optional)</label>
                    <textarea
                      id="mem-bio"
                      value={memBio}
                      onChange={(e) => setMemBio(e.target.value)}
                    />
                  </div>
                  <label style={{ display: "flex", alignItems: "center", gap: "0.45rem", marginBottom: "0.85rem" }}>
                    <input
                      type="checkbox"
                      checked={memLead}
                      onChange={(e) => setMemLead(e.target.checked)}
                    />
                    Chapter Lead / Coordinator
                  </label>
                  <button type="submit" className="btn btn-primary btn-sm">
                    {editingMemberId ? "Save Member Changes" : "Add Member"}
                  </button>
                </form>
              )}

              {canEditSelected && (
                <form onSubmit={handleSaveShowcase} className="card" style={{ marginTop: "1rem", background: "var(--stone)" }}>
                  <h4 style={{ marginTop: 0 }}>Chapter Custom Showcase (HTML)</h4>
                  <div className="field">
                    <label htmlFor="ch-showcase">Custom HTML / Embed</label>
                    <textarea
                      id="ch-showcase"
                      className="mono"
                      style={{ fontSize: "0.8rem" }}
                      value={showcaseHtml}
                      onChange={(e) => setShowcaseHtml(e.target.value)}
                      placeholder="Optional custom showcase markup for /<iso2> page"
                    />
                  </div>
                  <button type="submit" className="btn btn-ghost btn-sm">
                    Save Showcase
                  </button>
                </form>
              )}
            </>
          ) : (
            <p>Select a chapter on the left to view or edit its member roster.</p>
          )}
        </div>
      </div>

      <div className="grid-2" style={{ alignItems: "start" }}>
        <div className="card">
          <h3 style={{ marginTop: 0 }}>
            CMS: Outreach ({outreach.length}) &amp; Past Events ({pastEvents.length})
          </h3>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Kind</th>
                  <th>Title</th>
                  <th>Scope</th>
                </tr>
              </thead>
              <tbody>
                {outreach.map((o) => (
                  <tr key={o.id}>
                    <td><span className="tag">outreach</span></td>
                    <td>
                      <strong>{o.title}</strong>
                      <div style={{ fontSize: "0.82rem" }}>{o.summary}</div>
                    </td>
                    <td className="mono">
                      {o.chapter_code?.toUpperCase() || "GLOBAL"}{" "}
                      {(isCoreAdmin ||
                        (user.chapterCode &&
                          o.chapter_code?.toLowerCase() === user.chapterCode.toLowerCase())) && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => {
                            setEditingCmsId(o.id);
                            setCmsKind("outreach");
                            setCmsTitle(o.title);
                            setCmsDateLabel(o.date_label);
                            setCmsSummary(o.summary);
                          }}
                        >
                          Edit
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
                {pastEvents.map((p) => (
                  <tr key={p.id}>
                    <td><span className="tag tag--ok">past</span></td>
                    <td>
                      <strong>{p.title}</strong>
                      <div style={{ fontSize: "0.82rem" }}>{p.summary}</div>
                    </td>
                    <td className="mono">
                      {p.year_label || "-"}{" "}
                      {isCoreAdmin && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => {
                            setEditingCmsId(p.id);
                            setCmsKind("past_event");
                            setCmsTitle(p.title);
                            setCmsDateLabel(p.year_label);
                            setCmsSummary(p.summary);
                          }}
                        >
                          Edit
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <form onSubmit={handleSaveCms} className="card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
            <h3 style={{ marginTop: 0 }}>{editingCmsId ? "Edit CMS Entry" : "Add CMS Entry"}</h3>
            {editingCmsId && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  setEditingCmsId(null);
                  setCmsTitle("");
                  setCmsDateLabel("");
                  setCmsSummary("");
                }}
              >
                Cancel
              </button>
            )}
          </div>
          <div className="grid-2">
            <div className="field">
              <label htmlFor="cms-kind">Type</label>
              <select
                id="cms-kind"
                value={cmsKind}
                onChange={(e) => setCmsKind(e.target.value as "outreach" | "past_event")}
              >
                <option value="outreach">Outreach Initiative</option>
                {isCoreAdmin && <option value="past_event">Past Event Archive</option>}
              </select>
            </div>
            <div className="field">
              <label htmlFor="cms-date">Date / Year Label</label>
              <input
                id="cms-date"
                value={cmsDateLabel}
                onChange={(e) => setCmsDateLabel(e.target.value)}
                placeholder="July 2026"
              />
            </div>
          </div>
          <div className="field">
            <label htmlFor="cms-title">Title *</label>
            <input
              id="cms-title"
              required
              value={cmsTitle}
              onChange={(e) => setCmsTitle(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="cms-sum">Summary</label>
            <textarea
              id="cms-sum"
              value={cmsSummary}
              onChange={(e) => setCmsSummary(e.target.value)}
            />
          </div>
          <button type="submit" className="btn btn-primary btn-sm">
            {editingCmsId ? "Save Changes" : "Save CMS Entry"}
          </button>
        </form>
      </div>

      {isCoreAdmin && <NormalPagesCmsPanel onBanner={onBanner} />}
    </div>
  );
}
