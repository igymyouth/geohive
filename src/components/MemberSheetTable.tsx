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

  return (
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
  );
}
