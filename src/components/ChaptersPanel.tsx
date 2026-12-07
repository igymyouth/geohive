import { useCallback, useEffect, useMemo, useState } from "react";
import NormalPagesCmsPanel from "./NormalPagesCmsPanel";
import { chapterFlagUrl, escapeCsvCell } from "../lib/members";
import { isCoreAdmin as checkCoreAdmin } from "../lib/rbac";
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

type SubView = "sheet" | "chapters" | "cms_events" | "pages";

interface DraftRowPatch {
  full_name?: string;
  role_title?: string;
  institution?: string;
  contact?: string;
  slug?: string;
  user_id?: string | null;
  sort_order?: number;
  is_lead?: number;
  published?: number;
}

export default function ChaptersPanel({ user, onBanner }: Props) {
  const isCoreAdmin = checkCoreAdmin(user);
  const [subView, setSubView] = useState<SubView>("sheet");

  const [chapters, setChapters] = useState<Array<ChapterRecord & { member_count: number }>>([]);
  const [allMembers, setAllMembers] = useState<ChapterMemberRecord[]>([]);
  const [outreach, setOutreach] = useState<OutreachItemRecord[]>([]);
  const [pastEvents, setPastEvents] = useState<PastEventRecord[]>([]);
  const [rosterUsers, setRosterUsers] = useState<DbUser[]>([]);

  // Sheet Filters & Inline Drafts
  const [sheetSearch, setSheetSearch] = useState("");
  const [sheetChapterFilter, setSheetChapterFilter] = useState(isCoreAdmin ? "" : user.chapterCode || "");
  const [leadsOnly, setLeadsOnly] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, DraftRowPatch>>({});
  const [savingRowId, setSavingRowId] = useState<string | null>(null);

  // Selected chapter for Chapters tab + Full Add/Edit member form
  const [selectedCode, setSelectedCode] = useState(user.chapterCode || "");
  const [chCode, setChCode] = useState("");
  const [chName, setChName] = useState("");
  const [chFlag, setChFlag] = useState("");
  const [chLat, setChLat] = useState("");
  const [chLng, setChLng] = useState("");
  const [showcaseHtml, setShowcaseHtml] = useState("");

  // Detailed Add/Edit Member Form
  const [editingMemberId, setEditingMemberId] = useState<string | null>(null);
  const [memChapter, setMemChapter] = useState(user.chapterCode || "");
  const [memName, setMemName] = useState("");
  const [memRole, setMemRole] = useState("Youth Leader");
  const [memSlug, setMemSlug] = useState("");
  const [memUserId, setMemUserId] = useState("");
  const [memInstitution, setMemInstitution] = useState("");
  const [memBio, setMemBio] = useState("");
  const [memContact, setMemContact] = useState("");
  const [memSortOrder, setMemSortOrder] = useState("0");
  const [memLead, setMemLead] = useState(false);
  const [memPublished, setMemPublished] = useState(true);

  // Bulk CSV/TSV Import
  const [bulkText, setBulkText] = useState("");
  const [importingBulk, setImportingBulk] = useState(false);

  // CMS Outreach / Past Event
  const [editingCmsId, setEditingCmsId] = useState<string | null>(null);
  const [cmsKind, setCmsKind] = useState<"outreach" | "past_event">("outreach");
  const [cmsTitle, setCmsTitle] = useState("");
  const [cmsDateLabel, setCmsDateLabel] = useState("");
  const [cmsSummary, setCmsSummary] = useState("");

  const loadChaptersAndMembers = useCallback(async () => {
    const res = await fetch("/api/chapters?include=members");
    if (res.ok) {
      const data = (await res.json()) as {
        chapters: Array<ChapterRecord & { member_count: number }>;
        members?: ChapterMemberRecord[];
      };
      const nextChapters = data.chapters || [];
      setChapters(nextChapters);
      setAllMembers(data.members || []);
      setDrafts({});
      if (!memChapter && (user.chapterCode || nextChapters[0]?.code)) {
        setMemChapter(user.chapterCode || nextChapters[0].code);
      }
      if (nextChapters.length > 0 && !nextChapters.some((c) => c.code === selectedCode)) {
        setSelectedCode(user.chapterCode || nextChapters[0].code);
      }
    }
  }, [memChapter, selectedCode, user.chapterCode]);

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
    loadChaptersAndMembers();
    loadCms();
    if (isCoreAdmin) {
      fetch("/api/users")
        .then((r) => (r.ok ? r.json() : { users: [] }))
        .then((d: unknown) => setRosterUsers(((d as { users?: DbUser[] }).users) || []))
        .catch(() => {});
    }
  }, [loadChaptersAndMembers, loadCms, isCoreAdmin]);

  const canEditChapter = useCallback(
    (code: string) =>
      isCoreAdmin || Boolean(user.chapterCode && code.toLowerCase() === user.chapterCode.toLowerCase()),
    [isCoreAdmin, user.chapterCode],
  );

  const countryNameByCode = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of chapters) {
      map.set(c.code.toLowerCase(), c.name);
    }
    return map;
  }, [chapters]);

  const filteredMembers = useMemo(() => {
    const q = sheetSearch.trim().toLowerCase();
    return allMembers.filter((m) => {
      if (sheetChapterFilter && m.chapter_code.toLowerCase() !== sheetChapterFilter.toLowerCase()) {
        return false;
      }
      if (leadsOnly && m.is_lead !== 1) return false;
      if (!q) return true;
      const countryName = (countryNameByCode.get(m.chapter_code.toLowerCase()) || "").toLowerCase();
      return (
        m.full_name.toLowerCase().includes(q) ||
        m.role_title.toLowerCase().includes(q) ||
        m.institution.toLowerCase().includes(q) ||
        m.contact.toLowerCase().includes(q) ||
        (m.slug || "").toLowerCase().includes(q) ||
        m.chapter_code.toLowerCase().includes(q) ||
        countryName.includes(q)
      );
    });
  }, [allMembers, countryNameByCode, sheetChapterFilter, leadsOnly, sheetSearch]);

  const setDraftField = <K extends keyof DraftRowPatch>(id: string, field: K, value: DraftRowPatch[K]) => {
    setDrafts((prev) => ({
      ...prev,
      [id]: { ...(prev[id] || {}), [field]: value },
    }));
  };

  const handleSaveSheetRow = async (m: ChapterMemberRecord) => {
    const patch = drafts[m.id];
    if (!patch) return;
    setSavingRowId(m.id);
    try {
      const res = await fetch(`/api/chapters/${encodeURIComponent(m.chapter_code)}/members`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          id: m.id,
          ...(patch.full_name !== undefined ? { fullName: patch.full_name } : {}),
          ...(patch.role_title !== undefined ? { roleTitle: patch.role_title } : {}),
          ...(patch.institution !== undefined ? { institution: patch.institution } : {}),
          ...(patch.contact !== undefined ? { contact: patch.contact } : {}),
          ...(patch.slug !== undefined ? { slug: patch.slug } : {}),
          ...(patch.sort_order !== undefined ? { sortOrder: patch.sort_order } : {}),
          ...(patch.is_lead !== undefined ? { isLead: patch.is_lead === 1 } : {}),
          ...(patch.published !== undefined ? { published: patch.published === 1 } : {}),
          ...(isCoreAdmin && patch.user_id !== undefined ? { userId: patch.user_id } : {}),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; member?: ChapterMemberRecord };
      if (!res.ok || !data.member) {
        onBanner({ kind: "err", text: data.error || "Failed to update row." });
        return;
      }
      setAllMembers((prev) => prev.map((row) => (row.id === m.id ? data.member! : row)));
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[m.id];
        return next;
      });
      onBanner({ kind: "ok", text: `Saved sheet changes for ${data.member.full_name}.` });
    } finally {
      setSavingRowId(null);
    }
  };

  const handleExportCsv = () => {
    const headers = [
      "id",
      "country",
      "chapter_code",
      "full_name",
      "role_title",
      "institution",
      "contact",
      "slug",
      "user_id",
      "is_lead",
      "published",
      "sort_order",
      "bio",
    ];
    const rows = filteredMembers.map((m) =>
      [
        m.id,
        countryNameByCode.get(m.chapter_code.toLowerCase()) || m.chapter_code.toUpperCase(),
        m.chapter_code,
        m.full_name,
        m.role_title,
        m.institution,
        m.contact,
        m.slug || "",
        m.user_id || "",
        m.is_lead,
        m.published,
        m.sort_order,
        m.bio,
      ]
        .map(escapeCsvCell)
        .join(","),
    );
    const csv = [headers.join(","), ...rows].join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `geohive-members-${sheetChapterFilter || "all"}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const handleBulkPasteImport = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    const lines = bulkText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;

    setImportingBulk(true);
    let created = 0;
    let failed = 0;
    let firstErr = "";
    try {
      for (const line of lines) {
        const cols = line.includes("\t")
          ? line.split("\t").map((s) => s.trim())
          : line.split(",").map((s) => s.trim());
        const targetCode = (cols[0] || memChapter || user.chapterCode || "").toLowerCase();
        const fullName = cols[1] || "";
        if (!targetCode || fullName.length < 2) {
          failed += 1;
          if (!firstErr) firstErr = `Invalid row: "${line}"`;
          continue;
        }
        const res = await fetch(`/api/chapters/${encodeURIComponent(targetCode)}/members`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            fullName,
            roleTitle: cols[2] || "Youth Leader",
            contact: cols[3] || "",
            institution: cols[4] || "",
            isLead: /^(1|true|yes|lead)$/i.test(cols[5] || ""),
          }),
        });
        if (res.ok) {
          created += 1;
        } else {
          failed += 1;
          if (!firstErr) {
            const errJson = (await res.json().catch(() => ({}))) as { error?: string };
            firstErr = errJson.error || `HTTP ${res.status}`;
          }
        }
      }
      if (created > 0) setBulkText("");
      onBanner({
        kind: failed === 0 ? "ok" : "err",
        text: `Bulk sheet import: ${created} added, ${failed} skipped${firstErr ? ` (${firstErr})` : ""}.`,
      });
      await loadChaptersAndMembers();
    } finally {
      setImportingBulk(false);
    }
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
    await loadChaptersAndMembers();
  };

  const handleCreateChapter = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    const res = await fetch("/api/chapters", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        code: chCode,
        name: chName,
        flag: chFlag,
        lat: chLat.trim() === "" ? null : Number(chLat),
        lng: chLng.trim() === "" ? null : Number(chLng),
      }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string; chapter?: ChapterRecord };
    if (!res.ok) {
      onBanner({ kind: "err", text: data.error || "Failed to save chapter." });
      return;
    }
    setChCode("");
    setChName("");
    setChFlag("");
    setChLat("");
    setChLng("");
    if (data.chapter?.code) setSelectedCode(data.chapter.code);
    onBanner({ kind: "ok", text: "Chapter saved." });
    await loadChaptersAndMembers();
  };

  const startEditMember = (m: ChapterMemberRecord) => {
    setEditingMemberId(m.id);
    setMemChapter(m.chapter_code);
    setMemName(m.full_name);
    setMemRole(m.role_title);
    setMemSlug(m.slug || "");
    setMemUserId(m.user_id || "");
    setMemInstitution(m.institution || "");
    setMemBio(m.bio || "");
    setMemContact(m.contact || "");
    setMemSortOrder(String(m.sort_order ?? 0));
    setMemLead(m.is_lead === 1);
    setMemPublished(m.published === 1);
  };

  const resetMemberForm = () => {
    setEditingMemberId(null);
    setMemChapter(sheetChapterFilter || user.chapterCode || chapters[0]?.code || "in");
    setMemName("");
    setMemRole("Youth Leader");
    setMemSlug("");
    setMemUserId("");
    setMemInstitution("");
    setMemBio("");
    setMemContact("");
    setMemSortOrder("0");
    setMemLead(false);
    setMemPublished(true);
  };

  const handleAddOrUpdateMember = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    const targetCode = (memChapter || user.chapterCode || "").trim().toLowerCase();
    if (!targetCode) return;
    const res = await fetch(`/api/chapters/${encodeURIComponent(targetCode)}/members`, {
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
        sortOrder: Number(memSortOrder) || 0,
        isLead: memLead,
        published: memPublished,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      onBanner({ kind: "err", text: data.error || "Failed to save member." });
      return;
    }
    const wasEdit = Boolean(editingMemberId);
    resetMemberForm();
    onBanner({ kind: "ok", text: `${wasEdit ? "Updated" : "Added"} member in ${targetCode.toUpperCase()}.` });
    await loadChaptersAndMembers();
  };

  const handleDeleteMember = async (m: ChapterMemberRecord) => {
    const res = await fetch(
      `/api/chapters/${encodeURIComponent(m.chapter_code)}/members?id=${encodeURIComponent(m.id)}`,
      { method: "DELETE" },
    );
    if (res.ok) {
      onBanner({ kind: "ok", text: `Removed ${m.full_name} from ${m.chapter_code.toUpperCase()}.` });
      await loadChaptersAndMembers();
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
    await loadChaptersAndMembers();
  };

  useEffect(() => {
    const ch = chapters.find((c) => c.code === selectedCode);
    setShowcaseHtml(ch?.custom_html || "");
  }, [selectedCode, chapters]);

  const selectedChapterObj = chapters.find((c) => c.code === selectedCode) || null;
  const dirtyCount = Object.keys(drafts).length;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
        <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap" }}>
          <button
            type="button"
            onClick={() => setSubView("sheet")}
            className={`btn btn-sm ${subView === "sheet" ? "btn-primary" : "btn-ghost"}`}
          >
            Member Sheet ({allMembers.length})
          </button>
          <button
            type="button"
            onClick={() => setSubView("chapters")}
            className={`btn btn-sm ${subView === "chapters" ? "btn-primary" : "btn-ghost"}`}
          >
            Chapters ({chapters.length})
          </button>
          <button
            type="button"
            onClick={() => setSubView("cms_events")}
            className={`btn btn-sm ${subView === "cms_events" ? "btn-primary" : "btn-ghost"}`}
          >
            Outreach &amp; Past Events ({outreach.length + pastEvents.length})
          </button>
          {isCoreAdmin && (
            <button
              type="button"
              onClick={() => setSubView("pages")}
              className={`btn btn-sm ${subView === "pages" ? "btn-primary" : "btn-ghost"}`}
            >
              Normal Pages CMS
            </button>
          )}
        </div>

        {isCoreAdmin && (
          <button type="button" onClick={handleImportFirestore} className="btn btn-ghost btn-sm">
            Sync from igymweb Firestore
          </button>
        )}
      </div>

      {subView === "sheet" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
          <div className="card">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", flexWrap: "wrap", marginBottom: "0.9rem" }}>
              <div>
                <h3 style={{ margin: 0 }}>
                  Members Directory Sheet ({filteredMembers.length}
                  {filteredMembers.length !== allMembers.length ? ` of ${allMembers.length}` : ""})
                </h3>
                <p style={{ margin: 0, fontSize: "0.84rem" }}>
                  Spreadsheet-style editor replacing <em>GYM members 2026 Updated list</em>. Edit any allowed cell
                  inline and click <strong>Save</strong>.
                </p>
              </div>
              <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
                {dirtyCount > 0 && <span className="tag tag--warn">{dirtyCount} unsaved row(s)</span>}
                <button type="button" onClick={handleExportCsv} className="btn btn-ghost btn-sm">
                  Export CSV
                </button>
              </div>
            </div>

            <div className="grid-3" style={{ marginBottom: "0.9rem", alignItems: "end" }}>
              <div className="field" style={{ marginBottom: 0 }}>
                <label htmlFor="sheet-search">Filter / Search</label>
                <input
                  id="sheet-search"
                  value={sheetSearch}
                  onChange={(e) => setSheetSearch(e.target.value)}
                  placeholder="Name, country, email, role, school..."
                />
              </div>
              <div className="field" style={{ marginBottom: 0 }}>
                <label htmlFor="sheet-chapter">Chapter Column Filter</label>
                <select
                  id="sheet-chapter"
                  value={sheetChapterFilter}
                  onChange={(e) => setSheetChapterFilter(e.target.value)}
                >
                  <option value="">All Chapters ({allMembers.length})</option>
                  {chapters.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.name} ({c.code.toUpperCase()}) — {c.member_count}
                    </option>
                  ))}
                </select>
              </div>
              <label style={{ display: "inline-flex", alignItems: "center", gap: "0.45rem", marginBottom: "0.45rem", cursor: "pointer" }}>
                <input type="checkbox" checked={leadsOnly} onChange={(e) => setLeadsOnly(e.target.checked)} />
                Chapter Leads Only
              </label>
            </div>

            <div className="table-wrap" style={{ maxHeight: "560px", overflowY: "auto" }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Chapter</th>
                    <th>Full Name</th>
                    <th>Role Title</th>
                    <th>Institution</th>
                    <th>Contact / Email</th>
                    <th>Slug</th>
                    {isCoreAdmin && <th>User Link</th>}
                    <th>Ord</th>
                    <th>Lead</th>
                    <th>Pub</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredMembers.length === 0 ? (
                    <tr>
                      <td colSpan={isCoreAdmin ? 11 : 10}>No matching members found.</td>
                    </tr>
                  ) : (
                    filteredMembers.map((m) => {
                      const d = drafts[m.id] || {};
                      const editable = canEditChapter(m.chapter_code);
                      const dirty = Boolean(drafts[m.id]);
                      const nameVal = d.full_name ?? m.full_name;
                      const roleVal = d.role_title ?? m.role_title;
                      const instVal = d.institution ?? m.institution;
                      const contactVal = d.contact ?? m.contact;
                      const slugVal = d.slug ?? (m.slug || "");
                      const userVal = d.user_id !== undefined ? d.user_id || "" : m.user_id || "";
                      const sortVal = d.sort_order ?? m.sort_order;
                      const leadVal = (d.is_lead ?? m.is_lead) === 1;
                      const pubVal = (d.published ?? m.published) === 1;
                      const countryName =
                        countryNameByCode.get(m.chapter_code.toLowerCase()) || m.chapter_code.toUpperCase();
                      const flagImg = chapterFlagUrl(m.chapter_code);

                      return (
                        <tr
                          key={m.id}
                          style={dirty ? { background: "var(--yellow-pale)" } : undefined}
                        >
                          <td style={{ whiteSpace: "nowrap" }}>
                            <span style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem" }}>
                              {flagImg && (
                                <img
                                  src={flagImg}
                                  alt=""
                                  width={20}
                                  height={15}
                                  loading="lazy"
                                  className="chapter-flag-img"
                                />
                              )}
                              <span>{countryName}</span>
                            </span>
                          </td>
                          <td>
                            {editable ? (
                              <input
                                value={nameVal}
                                onChange={(e) => setDraftField(m.id, "full_name", e.target.value)}
                                style={{ minWidth: "145px", padding: "0.28rem 0.45rem", fontSize: "0.84rem" }}
                              />
                            ) : (
                              <strong>{m.full_name}</strong>
                            )}
                          </td>
                          <td>
                            {editable ? (
                              <input
                                value={roleVal}
                                onChange={(e) => setDraftField(m.id, "role_title", e.target.value)}
                                style={{ minWidth: "130px", padding: "0.28rem 0.45rem", fontSize: "0.82rem" }}
                              />
                            ) : (
                              m.role_title
                            )}
                          </td>
                          <td>
                            {editable ? (
                              <input
                                value={instVal}
                                placeholder="School / Org"
                                onChange={(e) => setDraftField(m.id, "institution", e.target.value)}
                                style={{ minWidth: "135px", padding: "0.28rem 0.45rem", fontSize: "0.82rem" }}
                              />
                            ) : (
                              m.institution
                            )}
                          </td>
                          <td>
                            {editable ? (
                              <input
                                value={contactVal}
                                placeholder="email@..."
                                onChange={(e) => setDraftField(m.id, "contact", e.target.value)}
                                style={{ minWidth: "145px", padding: "0.28rem 0.45rem", fontSize: "0.8rem" }}
                              />
                            ) : (
                              <span className="mono">{m.contact}</span>
                            )}
                          </td>
                          <td>
                            <div style={{ display: "flex", alignItems: "center", gap: "0.3rem" }}>
                              {editable ? (
                                <input
                                  value={slugVal}
                                  onChange={(e) => setDraftField(m.id, "slug", e.target.value)}
                                  className="mono"
                                  style={{ minWidth: "115px", padding: "0.28rem 0.4rem", fontSize: "0.75rem" }}
                                />
                              ) : (
                                <span className="mono">{m.slug}</span>
                              )}
                              {m.slug && (
                                <a
                                  href={`/members/${encodeURIComponent(m.slug)}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title="Open personal page"
                                  style={{ fontSize: "0.78rem" }}
                                >
                                  &#8599;
                                </a>
                              )}
                            </div>
                          </td>
                          {isCoreAdmin && (
                            <td>
                              <select
                                value={userVal}
                                onChange={(e) => setDraftField(m.id, "user_id", e.target.value || null)}
                                style={{ maxWidth: "140px", padding: "0.28rem 0.35rem", fontSize: "0.75rem" }}
                              >
                                <option value="">--</option>
                                {rosterUsers.map((u) => (
                                  <option key={u.id} value={u.id}>
                                    {u.display_name} ({u.email})
                                  </option>
                                ))}
                              </select>
                            </td>
                          )}
                          <td>
                            {editable ? (
                              <input
                                type="number"
                                value={sortVal}
                                onChange={(e) => setDraftField(m.id, "sort_order", Number(e.target.value) || 0)}
                                style={{ width: "54px", padding: "0.28rem 0.35rem", fontSize: "0.8rem" }}
                              />
                            ) : (
                              m.sort_order
                            )}
                          </td>
                          <td>
                            <input
                              type="checkbox"
                              disabled={!editable}
                              checked={leadVal}
                              onChange={(e) => setDraftField(m.id, "is_lead", e.target.checked ? 1 : 0)}
                            />
                          </td>
                          <td>
                            <input
                              type="checkbox"
                              disabled={!editable}
                              checked={pubVal}
                              onChange={(e) => setDraftField(m.id, "published", e.target.checked ? 1 : 0)}
                            />
                          </td>
                          <td>
                            {editable && (
                              <div style={{ display: "flex", gap: "0.3rem", flexWrap: "nowrap" }}>
                                {dirty && (
                                  <button
                                    type="button"
                                    disabled={savingRowId === m.id}
                                    onClick={() => handleSaveSheetRow(m)}
                                    className="btn btn-primary btn-sm"
                                  >
                                    {savingRowId === m.id ? "..." : "Save"}
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => startEditMember(m)}
                                  className="btn btn-ghost btn-sm"
                                >
                                  Bio
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteMember(m)}
                                  className="btn btn-ghost btn-sm"
                                >
                                  Del
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid-2" style={{ alignItems: "start" }}>
            <form onSubmit={handleAddOrUpdateMember} className="card">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
                <h4 style={{ marginTop: 0 }}>
                  {editingMemberId ? `Edit Full Profile: ${memName}` : "Add Member Row"}
                </h4>
                {editingMemberId && (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={resetMemberForm}>
                    Cancel Edit
                  </button>
                )}
              </div>

              <div className="grid-3">
                <div className="field">
                  <label htmlFor="mem-ch">Chapter *</label>
                  <select
                    id="mem-ch"
                    required
                    disabled={!isCoreAdmin || Boolean(editingMemberId)}
                    value={memChapter}
                    onChange={(e) => setMemChapter(e.target.value)}
                  >
                    {chapters.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.name} ({c.code.toUpperCase()})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="mem-name">Full Name *</label>
                  <input id="mem-name" required value={memName} onChange={(e) => setMemName(e.target.value)} />
                </div>
                <div className="field">
                  <label htmlFor="mem-role">Role Title</label>
                  <input id="mem-role" value={memRole} onChange={(e) => setMemRole(e.target.value)} />
                </div>
              </div>

              <div className="grid-3">
                <div className="field">
                  <label htmlFor="mem-slug">Slug (auto if blank)</label>
                  <input id="mem-slug" value={memSlug} onChange={(e) => setMemSlug(e.target.value)} placeholder="in-aarav-sharma" />
                </div>
                <div className="field">
                  <label htmlFor="mem-inst">Institution</label>
                  <input id="mem-inst" value={memInstitution} onChange={(e) => setMemInstitution(e.target.value)} />
                </div>
                <div className="field">
                  <label htmlFor="mem-sort">Sort Order</label>
                  <input id="mem-sort" type="number" value={memSortOrder} onChange={(e) => setMemSortOrder(e.target.value)} />
                </div>
              </div>

              <div className="grid-2">
                <div className="field">
                  <label htmlFor="mem-contact">Contact / Email</label>
                  <input id="mem-contact" value={memContact} onChange={(e) => setMemContact(e.target.value)} />
                </div>
                {isCoreAdmin && (
                  <div className="field">
                    <label htmlFor="mem-uid">Correlated GeoHive User</label>
                    <select id="mem-uid" value={memUserId} onChange={(e) => setMemUserId(e.target.value)}>
                      <option value="">-- Unlinked --</option>
                      {rosterUsers.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.display_name} ({u.email})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="field">
                <label htmlFor="mem-bio">Short Card Bio</label>
                <textarea id="mem-bio" value={memBio} onChange={(e) => setMemBio(e.target.value)} />
              </div>

              <div style={{ display: "flex", gap: "1rem", marginBottom: "0.85rem" }}>
                <label style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem", margin: 0 }}>
                  <input type="checkbox" checked={memLead} onChange={(e) => setMemLead(e.target.checked)} />
                  Chapter Lead
                </label>
                <label style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem", margin: 0 }}>
                  <input type="checkbox" checked={memPublished} onChange={(e) => setMemPublished(e.target.checked)} />
                  Published
                </label>
              </div>

              <button type="submit" className="btn btn-primary btn-sm">
                {editingMemberId ? "Save Member Changes" : "Add Member"}
              </button>
            </form>

            <form onSubmit={handleBulkPasteImport} className="card">
              <h4 style={{ marginTop: 0 }}>Paste Rows from Spreadsheet (CSV / TSV)</h4>
              <p style={{ fontSize: "0.84rem" }}>
                One member per line: <code>chapter_code, full_name, role_title, email, institution, lead(true/false)</code>
              </p>
              <div className="field">
                <textarea
                  className="mono"
                  style={{ fontSize: "0.78rem", minHeight: "140px" }}
                  value={bulkText}
                  onChange={(e) => setBulkText(e.target.value)}
                  placeholder={"in, Aarav Sharma, Chapter Lead, aarav@example.org, IISER Pune, true\nca, Maya Lin, Youth Leader, maya@example.org, UBC, false"}
                />
              </div>
              <button type="submit" disabled={importingBulk || !bulkText.trim()} className="btn btn-ghost btn-sm">
                {importingBulk ? "Importing..." : "Import Pasted Rows"}
              </button>
            </form>
          </div>
        </div>
      )}

      {subView === "chapters" && (
        <div className="grid-2" style={{ alignItems: "start" }}>
          <div className="card">
            <h3 style={{ marginTop: 0 }}>Chapters ({chapters.length})</h3>
            <div className="table-wrap" style={{ maxHeight: "480px", overflowY: "auto" }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Chapter</th>
                    <th>Members</th>
                    <th>Select</th>
                  </tr>
                </thead>
                <tbody>
                  {chapters.map((c) => {
                    const flagImg = chapterFlagUrl(c.code);
                    return (
                      <tr key={c.code}>
                        <td>
                          <div style={{ display: "inline-flex", alignItems: "center", gap: "0.45rem", flexWrap: "wrap" }}>
                            {flagImg && (
                              <img
                                src={flagImg}
                                alt=""
                                width={22}
                                height={16}
                                loading="lazy"
                                className="chapter-flag-img"
                              />
                            )}
                            <strong>{c.name}</strong>{" "}
                            <span className="mono tag">{c.code.toUpperCase()}</span>
                          </div>
                          {c.lat !== null && c.lng !== null && (
                            <div className="mono" style={{ fontSize: "0.72rem", color: "var(--ink-soft)" }}>
                              {c.lat.toFixed(2)}, {c.lng.toFixed(2)}
                            </div>
                          )}
                        </td>
                        <td className="mono">{c.member_count}</td>
                        <td>
                          <button
                            type="button"
                            onClick={() => setSelectedCode(c.code)}
                            className={`btn btn-sm ${selectedCode === c.code ? "btn-primary" : "btn-ghost"}`}
                          >
                            Custom HTML
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {isCoreAdmin && (
              <form onSubmit={handleCreateChapter} className="card" style={{ marginTop: "1rem", background: "var(--stone)" }}>
                <h4 style={{ marginTop: 0 }}>Add New Chapter</h4>
                <div className="grid-3">
                  <div className="field">
                    <label htmlFor="ch-code">ISO-2 *</label>
                    <input id="ch-code" required maxLength={2} value={chCode} onChange={(e) => setChCode(e.target.value)} placeholder="in" />
                  </div>
                  <div className="field">
                    <label htmlFor="ch-name">Country *</label>
                    <input id="ch-name" required value={chName} onChange={(e) => setChName(e.target.value)} placeholder="India" />
                  </div>
                  <div className="field">
                    <label htmlFor="ch-flag">Flag Override (optional)</label>
                    <input id="ch-flag" value={chFlag} onChange={(e) => setChFlag(e.target.value)} placeholder="SVG auto-resolved by ISO-2" />
                  </div>
                </div>
                <div className="grid-2">
                  <div className="field">
                    <label htmlFor="ch-lat">Latitude</label>
                    <input id="ch-lat" value={chLat} onChange={(e) => setChLat(e.target.value)} placeholder="20.5937" />
                  </div>
                  <div className="field">
                    <label htmlFor="ch-lng">Longitude</label>
                    <input id="ch-lng" value={chLng} onChange={(e) => setChLng(e.target.value)} placeholder="78.9629" />
                  </div>
                </div>
                <button type="submit" className="btn btn-primary btn-sm">
                  Add Chapter
                </button>
              </form>
            )}
          </div>

          <div>
            {selectedChapterObj && canEditChapter(selectedChapterObj.code) ? (
              <form onSubmit={handleSaveShowcase} className="card">
                <h3 style={{ marginTop: 0 }}>
                  Chapter Custom HTML — {selectedChapterObj.name} ({selectedChapterObj.code.toUpperCase()})
                </h3>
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
                  Save Custom HTML
                </button>
              </form>
            ) : (
              <div className="card">
                <p style={{ margin: 0 }}>Select a chapter you manage to view or edit optional custom HTML.</p>
              </div>
            )}
          </div>
        </div>
      )}

      {subView === "cms_events" && (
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
              <input id="cms-title" required value={cmsTitle} onChange={(e) => setCmsTitle(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="cms-sum">Summary</label>
              <textarea id="cms-sum" value={cmsSummary} onChange={(e) => setCmsSummary(e.target.value)} />
            </div>
            <button type="submit" className="btn btn-primary btn-sm">
              {editingCmsId ? "Save Changes" : "Save CMS Entry"}
            </button>
          </form>
        </div>
      )}

      {subView === "pages" && isCoreAdmin && <NormalPagesCmsPanel onBanner={onBanner} />}
    </div>
  );
}
