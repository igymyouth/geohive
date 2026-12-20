import { useState } from "react";
import { chapterFlagUrl } from "../lib/members";
import type { DraftRowPatch } from "../lib/chapters-csv";
import type { ChapterMemberRecord, ChapterRecord, DbUser } from "../lib/types";

export type { DraftRowPatch } from "../lib/chapters-csv";

interface Props {
  filteredMembers: ChapterMemberRecord[];
  allMembers: ChapterMemberRecord[];
  chapters: Array<ChapterRecord & { member_count: number }>;
  isCoreAdmin: boolean;
  drafts: Record<string, DraftRowPatch>;
  savingRowId: string | null;
  rosterUsers: DbUser[];
  sheetSearch: string;
  setSheetSearch: (v: string) => void;
  sheetChapterFilter: string;
  setSheetChapterFilter: (v: string) => void;
  leadsOnly: boolean;
  setLeadsOnly: (v: boolean) => void;
  dirtyCount: number;
  countryNameByCode: Map<string, string>;
  canEditChapter: (chapterCode: string) => boolean;
  setDraftField: (id: string, field: keyof DraftRowPatch, value: string | number | null) => void;
  handleSaveSheetRow: (m: ChapterMemberRecord) => void;
  startEditMember: (m: ChapterMemberRecord) => void;
  handleDeleteMember: (m: ChapterMemberRecord) => void;
  handleLinkMember: (m: ChapterMemberRecord) => void;
  handleUnlinkMember: (m: ChapterMemberRecord) => void;
  handleExportCsv: () => void;
}

export default function MemberSheetTable(props: Props) {
  const {
    filteredMembers,
    allMembers,
    chapters,
    isCoreAdmin,
    drafts,
    savingRowId,
    rosterUsers,
    sheetSearch,
    setSheetSearch,
    sheetChapterFilter,
    setSheetChapterFilter,
    leadsOnly,
    setLeadsOnly,
    dirtyCount,
    countryNameByCode,
    canEditChapter,
    setDraftField,
    handleSaveSheetRow,
    startEditMember,
    handleDeleteMember,
    handleLinkMember,
    handleUnlinkMember,
    handleExportCsv,
  } = props;
  // Simple list by default; the editable spreadsheet is one click away.
  const [mode, setMode] = useState<"list" | "sheet">(dirtyCount > 0 ? "sheet" : "list");

  return (
          <div className="card">
            <div className="members-head">
              <div>
                <h3>
                  Members <span className="members-count">{filteredMembers.length}{filteredMembers.length !== allMembers.length ? ` of ${allMembers.length}` : ""}</span>
                </h3>
                <p className="members-sub">
                  {mode === "list"
                    ? "Press Edit to change someone's details, or Link account so they can sign in."
                    : "Edit cells directly, then press Save on that row."}
                </p>
              </div>
              <div className="members-actions">
                {dirtyCount > 0 && <span className="tag tag--warn">{dirtyCount} unsaved</span>}
                <div className="seg" role="group" aria-label="View">
                  <button type="button" className={`btn btn-sm ${mode === "list" ? "btn-primary" : "btn-ghost"}`} onClick={() => setMode("list")}>
                    List
                  </button>
                  <button type="button" className={`btn btn-sm ${mode === "sheet" ? "btn-primary" : "btn-ghost"}`} onClick={() => setMode("sheet")}>
                    Edit as table
                  </button>
                </div>
                <button type="button" onClick={handleExportCsv} className="btn btn-ghost btn-sm">
                  Export CSV
                </button>
              </div>
            </div>

            <div className="members-filters">
              <input
                id="sheet-search"
                aria-label="Search members"
                value={sheetSearch}
                onChange={(e) => setSheetSearch(e.target.value)}
                placeholder="Search by name, school, email…"
              />
              <select id="sheet-chapter" aria-label="Chapter" value={sheetChapterFilter} onChange={(e) => setSheetChapterFilter(e.target.value)}>
                <option value="">All chapters ({allMembers.length})</option>
                {chapters.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name} ({c.member_count})
                  </option>
                ))}
              </select>
              <label className="members-check">
                <input type="checkbox" checked={leadsOnly} onChange={(e) => setLeadsOnly(e.target.checked)} />
                Chapter leads only
              </label>
            </div>

            {mode === "list" && (
              <div className="table-wrap">
                <table className="data-table members-list">
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Chapter</th>
                      <th>Role</th>
                      <th>School or organisation</th>
                      <th>Status</th>
                      <th aria-label="Actions" />
                    </tr>
                  </thead>
                  <tbody>
                    {filteredMembers.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="members-empty">No members match. Try another search or chapter.</td>
                      </tr>
                    ) : (
                      filteredMembers.map((m) => {
                        const editable = canEditChapter(m.chapter_code);
                        const flagImg = chapterFlagUrl(m.chapter_code);
                        const countryName = countryNameByCode.get(m.chapter_code.toLowerCase()) || m.chapter_code.toUpperCase();
                        return (
                          <tr key={m.id}>
                            <td>
                              <strong>{m.full_name}</strong>
                              {m.is_lead === 1 && <span className="tag members-lead">Lead</span>}
                            </td>
                            <td>
                              <span className="members-chapter">
                                {flagImg && <img src={flagImg} alt="" width={20} height={14} className="chapter-flag-img" />}
                                {countryName}
                              </span>
                            </td>
                            <td>{m.role_title || "—"}</td>
                            <td className="members-muted">{m.institution || "—"}</td>
                            <td>
                              <span className={`tag ${m.published === 1 ? "tag--ok" : ""}`}>{m.published === 1 ? "On website" : "Hidden"}</span>
                              {m.user_id && <span className="tag members-acct">Can sign in</span>}
                            </td>
                            <td className="members-row-actions">
                              {editable && (
                                <>
                                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => startEditMember(m)}>
                                    Edit
                                  </button>
                                  {!m.user_id ? (
                                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => handleLinkMember(m)} title="Let this person sign in to edit their page and plan outreach">
                                      Link account
                                    </button>
                                  ) : (
                                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => handleUnlinkMember(m)} title="Stop this account from editing the page; the page stays published">
                                      Unlink account
                                    </button>
                                  )}
                                  <button type="button" className="members-delete" onClick={() => handleDeleteMember(m)} aria-label={`Delete ${m.full_name}`} title="Delete">
                                    Delete
                                  </button>
                                </>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {mode === "sheet" && (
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
                                  Edit
                                </button>
                                {!m.user_id && (
                                  <button
                                    type="button"
                                    onClick={() => handleLinkMember(m)}
                                    className="btn btn-ghost btn-sm"
                                    title="Link a GeoHive account (or send an invite) so this leader can edit their own page and plan outreach"
                                  >
                                    Link account
                                  </button>
                                )}
                                {m.user_id && (
                                  <button
                                    type="button"
                                    onClick={() => handleUnlinkMember(m)}
                                    className="btn btn-ghost btn-sm"
                                    title="Detach this record from its GeoHive account (the account itself is kept; Link account can reconnect it)"
                                  >
                                    Unlink account
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => handleDeleteMember(m)}
                                  className="btn btn-ghost btn-sm"
                                >
                                  Delete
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
            )}
          </div>
  );
}
