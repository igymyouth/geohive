import type { ChapterRecord, DbUser } from "../lib/types";

type Setter<T> = React.Dispatch<React.SetStateAction<T>>;

interface Props {
  chapters: Array<ChapterRecord & { member_count: number }>;
  rosterUsers: DbUser[];
  isCoreAdmin: boolean;
  /** Core Admins and the I-GYM-wide coordinator may add members to any chapter. */
  canPickChapter?: boolean;
  editingMemberId: string | null;
  memChapter: string;
  setMemChapter: Setter<string>;
  memName: string;
  setMemName: Setter<string>;
  memRole: string;
  setMemRole: Setter<string>;
  memSlug: string;
  setMemSlug: Setter<string>;
  memUserId: string;
  setMemUserId: Setter<string>;
  memInstitution: string;
  setMemInstitution: Setter<string>;
  memBio: string;
  setMemBio: Setter<string>;
  memContact: string;
  setMemContact: Setter<string>;
  memSortOrder: string;
  setMemSortOrder: Setter<string>;
  memLead: boolean;
  setMemLead: Setter<boolean>;
  memPublished: boolean;
  setMemPublished: Setter<boolean>;
  onSubmit: (e: React.SyntheticEvent<HTMLFormElement>) => void;
  onCancelEdit: () => void;
}

export default function MemberFormPanel(props: Props) {
  const {
    chapters, rosterUsers, isCoreAdmin, canPickChapter = isCoreAdmin, editingMemberId,
    memChapter, setMemChapter, memName, setMemName, memRole, setMemRole,
    memSlug, setMemSlug, memUserId, setMemUserId, memInstitution, setMemInstitution,
    memBio, setMemBio, memContact, setMemContact, memSortOrder, setMemSortOrder,
    memLead, setMemLead, memPublished, setMemPublished, onSubmit, onCancelEdit,
  } = props;

  return (
            <form onSubmit={onSubmit} className="card">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
                <h4 style={{ marginTop: 0 }}>
                  {editingMemberId ? `Edit member · ${memName}` : "Add a member"}
                </h4>
                {editingMemberId && (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={onCancelEdit}>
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
                    disabled={!canPickChapter || Boolean(editingMemberId)}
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
                    <label htmlFor="mem-uid">Linked GeoHive account</label>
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
  );
}
