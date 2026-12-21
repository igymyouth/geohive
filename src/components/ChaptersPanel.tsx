import { useCallback, useEffect, useMemo, useState } from "react";
import CmsEventsPanel from "./CmsEventsPanel";
import NormalPagesCmsPanel from "./NormalPagesCmsPanel";
import {
  buildMemberUpsertBody,
  buildMembersCsv,
  buildSheetRowPatchBody,
  emptyMemberFormValues,
  filterChapterMembers,
  memberFormValuesFromRecord,
  parseBulkMemberLine,
} from "../lib/chapters-csv";
import MemberSheetTable, { type DraftRowPatch } from "./MemberSheetTable";
import AddPanel from "./AddPanel";
import MemberFormPanel from "./MemberFormPanel";
import OnboardingPanel from "./OnboardingPanel";
import BulkImportPanel from "./BulkImportPanel";
import ChapterListCard from "./ChapterListCard";
import ChapterShowcaseCard from "./ChapterShowcaseCard";
import { hasAllChapterScope, isCoreAdmin as checkCoreAdmin } from "../lib/rbac";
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

type SubView = "sheet" | "onboarding" | "chapters" | "cms_events" | "pages";

export default function ChaptersPanel({ user, onBanner }: Props) {
  const isCoreAdmin = checkCoreAdmin(user);
  // Core Admins and the I-GYM-wide coordinator work across every chapter.
  const allChapters = hasAllChapterScope(user);
  const [subView, setSubView] = useState<SubView>("sheet");

  const [chapters, setChapters] = useState<Array<ChapterRecord & { member_count: number }>>([]);
  const [allMembers, setAllMembers] = useState<ChapterMemberRecord[]>([]);
  const [outreach, setOutreach] = useState<OutreachItemRecord[]>([]);
  const [pastEvents, setPastEvents] = useState<PastEventRecord[]>([]);
  const [rosterUsers, setRosterUsers] = useState<DbUser[]>([]);

  // Sheet Filters & Inline Drafts
  const [sheetSearch, setSheetSearch] = useState("");
  const [sheetChapterFilter, setSheetChapterFilter] = useState(allChapters ? "" : user.chapterCode || "");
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
  const [bulkPublished, setBulkPublished] = useState(true);
  const [importingBulk, setImportingBulk] = useState(false);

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
      allChapters || Boolean(user.chapterCode && code.toLowerCase() === user.chapterCode.toLowerCase()),
    [allChapters, user.chapterCode],
  );

  const countryNameByCode = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of chapters) {
      map.set(c.code.toLowerCase(), c.name);
    }
    return map;
  }, [chapters]);

  const filteredMembers = useMemo(
    () =>
      filterChapterMembers(
        allMembers,
        { search: sheetSearch, chapterFilter: sheetChapterFilter, leadsOnly },
        countryNameByCode,
      ),
    [allMembers, countryNameByCode, sheetChapterFilter, leadsOnly, sheetSearch],
  );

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
        body: JSON.stringify({ id: m.id, ...buildSheetRowPatchBody(patch, isCoreAdmin) }),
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
    const csv = buildMembersCsv(filteredMembers, countryNameByCode);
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
        const parsed = parseBulkMemberLine(line, memChapter || user.chapterCode || "");
        if (!parsed) {
          failed += 1;
          if (!firstErr) firstErr = `Invalid row: "${line}"`;
          continue;
        }
        const res = await fetch(`/api/chapters/${encodeURIComponent(parsed.chapterCode)}/members`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            fullName: parsed.fullName,
            roleTitle: parsed.roleTitle,
            contact: parsed.contact,
            institution: parsed.institution,
            isLead: parsed.isLead,
            published: bulkPublished,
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

  const applyMemberFormValues = (v: ReturnType<typeof memberFormValuesFromRecord>) => {
    setMemChapter(v.chapterCode);
    setMemName(v.fullName);
    setMemRole(v.roleTitle);
    setMemSlug(v.slug);
    setMemUserId(v.userId);
    setMemInstitution(v.institution);
    setMemBio(v.bio);
    setMemContact(v.contact);
    setMemSortOrder(v.sortOrder);
    setMemLead(v.isLead);
    setMemPublished(v.published);
  };

  const startEditMember = (m: ChapterMemberRecord) => {
    setEditingMemberId(m.id);
    applyMemberFormValues(memberFormValuesFromRecord(m));
  };

  const resetMemberForm = () => {
    setEditingMemberId(null);
    applyMemberFormValues(
      emptyMemberFormValues(sheetChapterFilter || user.chapterCode || chapters[0]?.code || "in"),
    );
  };

  const handleAddOrUpdateMember = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    const targetCode = (memChapter || user.chapterCode || "").trim().toLowerCase();
    if (!targetCode) return;
    const res = await fetch(`/api/chapters/${encodeURIComponent(targetCode)}/members`, {
      method: editingMemberId ? "PATCH" : "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(
        buildMemberUpsertBody(
          {
            chapterCode: memChapter,
            fullName: memName,
            roleTitle: memRole,
            slug: memSlug,
            userId: memUserId,
            institution: memInstitution,
            bio: memBio,
            contact: memContact,
            sortOrder: memSortOrder,
            isLead: memLead,
            published: memPublished,
          },
          { editingId: editingMemberId, isCoreAdmin },
        ),
      ),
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

  const handleLinkMember = async (m: ChapterMemberRecord) => {
    const suggested = /@/.test(m.contact || "") ? m.contact : "";
    const email = window.prompt(
      `Email for ${m.full_name}'s GeoHive account. If no account exists yet, one is created and an invite email is sent.`,
      suggested,
    );
    if (!email) return;
    const res = await fetch(`/api/chapters/${encodeURIComponent(m.chapter_code)}/members/link`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ memberId: m.id, email: email.trim(), sendInvite: true }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string; created?: boolean; emailSent?: boolean };
    if (!res.ok) {
      onBanner({ kind: "err", text: data.error || "Could not link the account." });
      return;
    }
    onBanner({
      kind: "ok",
      text: data.created
        ? `Invited ${m.full_name}${data.emailSent ? " — invite email sent" : " (email could not be sent; share the sign-in link yourself)"}.`
        : `Linked ${m.full_name} to their existing account.`,
    });
    await loadChaptersAndMembers();
  };

  const handleUnlinkMember = async (m: ChapterMemberRecord) => {
    const confirmed = window.confirm(
      `Unlink ${m.full_name}'s GeoHive account? They will no longer be able to edit their own page or plan outreach until you link an account again. The account itself is not deleted, and their public page stays published.`,
    );
    if (!confirmed) return;
    const res = await fetch(`/api/chapters/${encodeURIComponent(m.chapter_code)}/members/unlink`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ memberId: m.id }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      onBanner({ kind: "err", text: data.error || "Could not unlink the account." });
      return;
    }
    onBanner({ kind: "ok", text: `Unlinked ${m.full_name}. Use Link account to reconnect an account.` });
    await loadChaptersAndMembers();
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
        <div className="subtabs" role="group" aria-label="Chapter & members sections">
          <button
            type="button"
            onClick={() => setSubView("sheet")}
            className={`btn btn-sm ${subView === "sheet" ? "btn-primary" : "btn-ghost"}`}
          >
            Member Sheet ({allMembers.length})
          </button>
          <button
            type="button"
            onClick={() => setSubView("onboarding")}
            className={`btn btn-sm ${subView === "onboarding" ? "btn-primary" : "btn-ghost"}`}
          >
            Onboarding (
            {allMembers.filter(
              (m) => !m.user_id && (isCoreAdmin || m.chapter_code.toLowerCase() === (user.chapterCode || "").toLowerCase()),
            ).length}
            )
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
              Site pages
            </button>
          )}
        </div>

        {isCoreAdmin && (
          <button type="button" onClick={handleImportFirestore} className="btn btn-ghost btn-sm">
            Import from i-gymyouth.org
          </button>
        )}
      </div>

      {subView === "sheet" && (
        <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
          <MemberSheetTable
            filteredMembers={filteredMembers}
            allMembers={allMembers}
            chapters={chapters}
            isCoreAdmin={isCoreAdmin}
            drafts={drafts}
            savingRowId={savingRowId}
            rosterUsers={rosterUsers}
            sheetSearch={sheetSearch}
            setSheetSearch={setSheetSearch}
            sheetChapterFilter={sheetChapterFilter}
            setSheetChapterFilter={setSheetChapterFilter}
            leadsOnly={leadsOnly}
            setLeadsOnly={setLeadsOnly}
            dirtyCount={dirtyCount}
            countryNameByCode={countryNameByCode}
            canEditChapter={canEditChapter}
            setDraftField={setDraftField}
            handleSaveSheetRow={handleSaveSheetRow}
            startEditMember={startEditMember}
            handleDeleteMember={handleDeleteMember}
            handleLinkMember={handleLinkMember}
            handleUnlinkMember={handleUnlinkMember}
            handleExportCsv={handleExportCsv}
          />

          {/* Add / import forms stay closed until asked for; editing opens the form. */}
          <div className="add-row">
            <AddPanel label="+ Add a member" forceOpen={Boolean(editingMemberId)} onClose={resetMemberForm}>
            <MemberFormPanel
              chapters={chapters}
              rosterUsers={rosterUsers}
              isCoreAdmin={isCoreAdmin}
              canPickChapter={allChapters}
              editingMemberId={editingMemberId}
              memChapter={memChapter}
              setMemChapter={setMemChapter}
              memName={memName}
              setMemName={setMemName}
              memRole={memRole}
              setMemRole={setMemRole}
              memSlug={memSlug}
              setMemSlug={setMemSlug}
              memUserId={memUserId}
              setMemUserId={setMemUserId}
              memInstitution={memInstitution}
              setMemInstitution={setMemInstitution}
              memBio={memBio}
              setMemBio={setMemBio}
              memContact={memContact}
              setMemContact={setMemContact}
              memSortOrder={memSortOrder}
              setMemSortOrder={setMemSortOrder}
              memLead={memLead}
              setMemLead={setMemLead}
              memPublished={memPublished}
              setMemPublished={setMemPublished}
              onSubmit={handleAddOrUpdateMember}
              onCancelEdit={resetMemberForm}
            />
            </AddPanel>

            <AddPanel label="Import several from a spreadsheet">
            <BulkImportPanel
              bulkText={bulkText}
              setBulkText={setBulkText}
              bulkPublished={bulkPublished}
              setBulkPublished={setBulkPublished}
              importingBulk={importingBulk}
              onSubmit={handleBulkPasteImport}
            />
            </AddPanel>
          </div>
        </div>
      )}

      {subView === "onboarding" && (
        <OnboardingPanel user={user} chapters={chapters} onBanner={onBanner} onReloadMembers={loadChaptersAndMembers} />
      )}

      {subView === "chapters" && (
        <div className="grid-2" style={{ alignItems: "start" }}>
          <ChapterListCard
            chapters={chapters}
            isCoreAdmin={isCoreAdmin}
            selectedCode={selectedCode}
            setSelectedCode={setSelectedCode}
            chCode={chCode}
            setChCode={setChCode}
            chName={chName}
            setChName={setChName}
            chFlag={chFlag}
            setChFlag={setChFlag}
            chLat={chLat}
            setChLat={setChLat}
            chLng={chLng}
            setChLng={setChLng}
            onCreateChapter={handleCreateChapter}
          />

          <ChapterShowcaseCard
            selectedChapterObj={selectedChapterObj}
            canEditChapter={canEditChapter}
            showcaseHtml={showcaseHtml}
            setShowcaseHtml={setShowcaseHtml}
            onSaveShowcase={handleSaveShowcase}
          />
        </div>
      )}

      {subView === "cms_events" && (
        <CmsEventsPanel
          user={user}
          chapters={chapters}
          outreach={outreach}
          pastEvents={pastEvents}
          onReloadCms={loadCms}
          onBanner={onBanner}
        />
      )}

      {subView === "pages" && isCoreAdmin && <NormalPagesCmsPanel onBanner={onBanner} />}
    </div>
  );
}
