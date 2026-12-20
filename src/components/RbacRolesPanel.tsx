import { Fragment, useCallback, useEffect, useState } from "react";
import AddPanel from "./AddPanel";
import { ALL_FEATURES, buildFullRoleCapabilities, parseFeatureOverrides, isCoreAdmin as checkCoreAdmin } from "../lib/rbac";
import type {
  BaseUserRole,
  DbUser,
  FeatureKey,
  FeatureMap,
  RbacRoleRecord,
  SessionUser,
  UserStatus,
} from "../lib/types";

interface Props {
  initialUser: SessionUser;
  onBanner: (b: { kind: "ok" | "err"; text: string }) => void;
  onAuthRefresh: () => Promise<void>;
}

type RoleRowWithCount = RbacRoleRecord & { user_count?: number };
type RosterUser = Omit<DbUser, "firebase_uid" | "auth_providers">;

const FEATURE_LABELS: Record<FeatureKey, string> = {
  events: "Events",
  cms: "Chapters, members & Reviews",
  links: "Short links & QR",
  tlm: "Learning materials",
  media: "Photos & files",
  configs: "Settings",
  deploys: "Publish website",
  applications: "Applications & history",
  expenses: "Expenses & budgets",
  roles: "People & roles",
  email: "Email event attendees",
  profile: "My page & outreach",
};

const USER_OVERRIDE_KEYS: FeatureKey[] = [
  "events",
  "cms",
  "links",
  "tlm",
  "media",
  "expenses",
  "deploys",
  "applications",
  "roles",
  "email",
  "profile",
];

const EMPTY_CAPS: FeatureMap = {
  events: false,
  cms: false,
  links: false,
  tlm: true,
  media: false,
  configs: false,
  deploys: false,
  applications: false,
  expenses: false,
  roles: false,
  email: false,
  profile: true,
};

export default function RbacRolesPanel({ initialUser, onBanner, onAuthRefresh }: Props) {
  const actorIsCoreAdmin = checkCoreAdmin(initialUser);
  const [roles, setRoles] = useState<RoleRowWithCount[]>([]);
  const [users, setUsers] = useState<RosterUser[]>([]);

  // Role form state
  const [editingSlug, setEditingSlug] = useState<string | null>(null);
  const [roleSlug, setRoleSlug] = useState("");
  const [roleName, setRoleName] = useState("");
  const [roleDesc, setRoleDesc] = useState("");
  const [roleBase, setRoleBase] = useState<BaseUserRole>("chapter_coordinator");
  const [roleCaps, setRoleCaps] = useState<FeatureMap>({ ...EMPTY_CAPS });
  const [savingRole, setSavingRole] = useState(false);

  // Per-user draft role/chapter
  const [userDrafts, setUserDrafts] = useState<Record<string, { role: string; chapterCode: string }>>({});

  // Invite form state
  const [newEmail, setNewEmail] = useState("");
  const [newName, setNewName] = useState("");
  const [newRole, setNewRole] = useState("chapter_coordinator");
  const [newChapter, setNewChapter] = useState("");
  // Invite email notification toggle: on by default, admin can turn it off
  // per invite (mirrors the API's sendEmailNotification flag).
  const [sendInviteEmail, setSendInviteEmail] = useState(true);
  // Per-row role-change email toggles; absent = on (the default).
  const [roleEmailToggles, setRoleEmailToggles] = useState<Record<string, boolean>>({});

  const loadAll = useCallback(async () => {
    const [rolesRes, usersRes] = await Promise.all([fetch("/api/roles"), fetch("/api/users")]);
    if (rolesRes.ok) {
      const data = (await rolesRes.json()) as { roles: RoleRowWithCount[] };
      setRoles(data.roles || []);
    }
    if (usersRes.ok) {
      const data = (await usersRes.json()) as { users: RosterUser[] };
      setUsers(data.users || []);
      setUserDrafts({});
      setRoleEmailToggles({});
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const startEditRole = (r: RoleRowWithCount) => {
    setEditingSlug(r.slug);
    setRoleSlug(r.slug);
    setRoleName(r.name);
    setRoleDesc(r.description);
    setRoleBase(r.base_role);
    setRoleCaps(buildFullRoleCapabilities(r.capabilities_json, r.base_role));
  };

  const resetRoleForm = () => {
    setEditingSlug(null);
    setRoleSlug("");
    setRoleName("");
    setRoleDesc("");
    setRoleBase("chapter_coordinator");
    setRoleCaps({ ...EMPTY_CAPS });
  };

  const handleSaveRole = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSavingRole(true);
    try {
      const res = await fetch("/api/roles", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          slug: editingSlug || roleSlug || roleName,
          name: roleName,
          description: roleDesc,
          baseRole: roleBase,
          capabilities: roleCaps,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; role?: RoleRowWithCount };
      if (!res.ok || !data.role) {
        onBanner({ kind: "err", text: data.error || "Couldn't save the role." });
        return;
      }
      onBanner({ kind: "ok", text: `Saved role "${data.role.name}" (${data.role.slug}).` });
      startEditRole(data.role);
      await Promise.all([loadAll(), onAuthRefresh()]);
    } finally {
      setSavingRole(false);
    }
  };

  const handleDeleteRole = async (slug: string) => {
    const res = await fetch(`/api/roles?slug=${encodeURIComponent(slug)}`, { method: "DELETE" });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      onBanner({ kind: "err", text: data.error || "Failed to delete role." });
      return;
    }
    if (editingSlug === slug) resetRoleForm();
    onBanner({ kind: "ok", text: `Deleted custom role "${slug}".` });
    await loadAll();
  };

  const handleInviteUser = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    const res = await fetch("/api/users", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: newEmail,
        displayName: newName,
        role: newRole,
        chapterCode: newChapter || null,
        sendEmailNotification: sendInviteEmail,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string; emailSent?: boolean };
    if (!res.ok) {
      onBanner({ kind: "err", text: data.error || "Failed to invite user." });
      return;
    }
    setNewEmail("");
    setNewName("");
    setNewChapter("");
    onBanner({
      kind: "ok",
      text: sendInviteEmail
        ? data.emailSent
          ? "User invited to GeoHive roster — invite email sent."
          : "User invited to GeoHive roster (the invite email didn't send — see Emails to approve)."
        : "User invited to GeoHive roster (invite email turned off).",
    });
    await loadAll();
  };

  const handleSaveUserAssignment = async (u: RosterUser) => {
    const draft = userDrafts[u.id];
    if (!draft) return;
    const res = await fetch("/api/users", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        id: u.id,
        role: draft.role,
        chapterCode: draft.chapterCode.trim() || null,
        sendEmailNotification: roleEmailToggles[u.id] !== false,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string; emailSent?: boolean | null };
    if (!res.ok) {
      onBanner({ kind: "err", text: data.error || "Failed to update user role." });
      return;
    }
    onBanner({
      kind: "ok",
      text: `Updated role assignment for ${u.display_name}.${
        data.emailSent === null
          ? ""
          : data.emailSent
            ? " Role-change email sent."
            : roleEmailToggles[u.id] === false
              ? " Role-change email turned off."
              : " The email about the role change didn't send (see Emails to approve)."
      }`,
    });
    await Promise.all([loadAll(), onAuthRefresh()]);
  };

  const handleUpdateUserStatus = async (id: string, status: UserStatus) => {
    const res = await fetch("/api/users", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id, status }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      onBanner({ kind: "err", text: data.error || "Failed to update status." });
      return;
    }
    await loadAll();
  };

  const handleToggleUserFeature = async (targetUser: RosterUser, feature: FeatureKey) => {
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
      onBanner({ kind: "err", text: data.error || "Failed to update override." });
      return;
    }
    onBanner({ kind: "ok", text: `Updated "${feature}" access for ${targetUser.display_name}.` });
    await Promise.all([loadAll(), onAuthRefresh()]);
  };

  const selectedInviteRoleObj = roles.find((r) => r.slug === newRole);
  const [openRow, setOpenRow] = useState<{ id: string; mode: "role" | "access" } | null>(null);
  const roleNameBySlug = new Map(roles.map((r) => [r.slug, r.name]));
  const roleLabelFor = (u: RosterUser) => {
    const base = roles.find((r) => r.slug === u.role)?.base_role || u.role;
    if (base === "chapter_coordinator" && !u.chapter_code) return "I-GYM Coordinator";
    const raw = roleNameBySlug.get(u.role) || u.role.replace(/_/g, " ");
    const name = raw === "Member" ? "Youth Leader" : raw;
    return u.chapter_code ? `${name} · ${u.chapter_code.toUpperCase()}` : name;
  };
  const initialsOf = (name: string) =>
    name
      .split(/\s+/)
      .map((w) => w[0] || "")
      .slice(0, 2)
      .join("")
      .toUpperCase();

  return (
    <div className="panel-stack">
      <AddPanel label="+ Invite someone">
        <form onSubmit={handleInviteUser} className="card">
          <h3 style={{ marginTop: 0 }}>Invite someone</h3>
          <p className="field-hint" style={{ marginTop: "-0.4rem" }}>They get an email with a link to sign in with Google.</p>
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
                onChange={(e) => setNewRole(e.target.value)}
              >
                {roles.length === 0 ? (
                  <>
                    <option value="core_admin">Core Admin</option>
                    <option value="chapter_coordinator">Chapter Coordinator</option>
                    <option value="member">Member</option>
                  </>
                ) : (
                  roles.map((r) => (
                    <option key={r.slug} value={r.slug}>
                      {r.name} ({r.slug})
                    </option>
                  ))
                )}
              </select>
            </div>
            <div className="field">
              <label htmlFor="usr-chap">
                Chapter (2 letters)
                {selectedInviteRoleObj?.base_role === "chapter_coordinator" && !actorIsCoreAdmin ? " *" : ""}
              </label>
              <input
                id="usr-chap"
                required={selectedInviteRoleObj?.base_role === "chapter_coordinator" && !actorIsCoreAdmin}
                value={newChapter}
                onChange={(e) => setNewChapter(e.target.value)}
                placeholder="ca, in, gb..."
              />
              {selectedInviteRoleObj?.base_role === "chapter_coordinator" && actorIsCoreAdmin && (
                <span className="field-hint">Leave the chapter blank for the I-GYM coordinator, who leads I-GYM and can do everything a Core Admin can.</span>
              )}
            </div>
          </div>
          <div style={{ marginBottom: "0.85rem" }}>
            <label style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem", margin: 0 }}>
              <input
                type="checkbox"
                checked={sendInviteEmail}
                onChange={(e) => setSendInviteEmail(e.target.checked)}
              />
              Send invite email to this address
            </label>
          </div>
          <button type="submit" className="btn btn-primary">
            Send invite
          </button>
        </form>
      </AddPanel>

      <div className="card">
        <div className="members-head">
          <div>
            <h3>
              People <span className="members-count">{users.length}</span>
            </h3>
            <p className="members-sub">Everyone who can sign in to GeoHive, and their role.</p>
          </div>
        </div>
        <div className="table-wrap">
          <table className="data-table people-list">
            <thead>
              <tr>
                <th>Person</th>
                <th>Role</th>
                <th>Status</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {users.map((u) => {
                const overrides = parseFeatureOverrides(u.feature_overrides_json);
                const draft = userDrafts[u.id] || { role: u.role, chapterCode: u.chapter_code || "" };
                const dirty = draft.role !== u.role || (draft.chapterCode.trim() || "") !== (u.chapter_code || "");
                const open = openRow?.id === u.id ? openRow.mode : null;
                const extraCount = Object.values(overrides).filter((v) => typeof v === "boolean").length;
                return (
                  <Fragment key={u.id}>
                    <tr className={open ? "is-open" : ""}>
                      <td>
                        <div className="people-who">
                          <span className="jr-avatar" aria-hidden="true">
                            {initialsOf(u.display_name || u.email)}
                          </span>
                          <div>
                            <strong>{u.display_name}</strong>
                            <span className="jr-email">{u.email}</span>
                          </div>
                        </div>
                      </td>
                      <td>
                        {roleLabelFor(u)}
                        {extraCount > 0 && <span className="tag people-extra">+{extraCount} extra</span>}
                      </td>
                      <td>
                        <span className={`tag ${u.status === "active" ? "tag--ok" : "tag--warn"}`}>
                          {u.status === "active" ? "Active" : u.status === "invited" ? "Invited" : "Suspended"}
                        </span>
                      </td>
                      <td className="members-row-actions">
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpenRow(open === "role" ? null : { id: u.id, mode: "role" })}>
                          Change role
                        </button>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpenRow(open === "access" ? null : { id: u.id, mode: "access" })}>
                          Extra access
                        </button>
                        {u.id !== initialUser.id && (
                          <button
                            type="button"
                            className="members-delete"
                            onClick={() => handleUpdateUserStatus(u.id, u.status === "suspended" ? "active" : "suspended")}
                          >
                            {u.status === "suspended" ? "Restore" : "Suspend"}
                          </button>
                        )}
                      </td>
                    </tr>
                    {open === "role" && (
                      <tr className="people-detail">
                        <td colSpan={4}>
                          <div className="people-role-edit">
                            <div className="field">
                              <label htmlFor={`pr-role-${u.id}`}>Role</label>
                              <select
                                id={`pr-role-${u.id}`}
                                value={draft.role}
                                onChange={(e) => setUserDrafts((prev) => ({ ...prev, [u.id]: { ...draft, role: e.target.value } }))}
                              >
                                {roles.map((r) => (
                                  <option key={r.slug} value={r.slug}>
                                    {r.name === "Member" ? "Youth Leader" : r.name}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div className="field">
                              <label htmlFor={`pr-ch-${u.id}`}>Chapter</label>
                              <input
                                id={`pr-ch-${u.id}`}
                                value={draft.chapterCode}
                                maxLength={2}
                                placeholder="e.g. in"
                                onChange={(e) => setUserDrafts((prev) => ({ ...prev, [u.id]: { ...draft, chapterCode: e.target.value } }))}
                              />
                              <span className="field-hint">Two letters, e.g. in. For a Chapter Coordinator, leave blank to make them the I-GYM coordinator.</span>
                            </div>
                            <div className="people-role-foot">
                            <label className="members-check">
                              <input
                                type="checkbox"
                                checked={roleEmailToggles[u.id] !== false}
                                onChange={(e) => setRoleEmailToggles((prev) => ({ ...prev, [u.id]: e.target.checked }))}
                              />
                              Email them about the change
                            </label>
                            <div className="people-role-actions">
                              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpenRow(null)}>
                                Cancel
                              </button>
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                disabled={!dirty}
                                onClick={() => {
                                  void handleSaveUserAssignment(u);
                                  setOpenRow(null);
                                }}
                              >
                                Save
                              </button>
                            </div>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                    {open === "access" && (
                      <tr className="people-detail">
                        <td colSpan={4}>
                          <p className="field-hint" style={{ marginTop: 0 }}>
                            Turn single sections on or off for this person only, on top of their role. Click to switch between
                            role default, on and off.
                          </p>
                          <div className="people-access">
                            {USER_OVERRIDE_KEYS.map((fk) => {
                              const ov = overrides[fk];
                              return (
                                <button
                                  key={fk}
                                  type="button"
                                  onClick={() => handleToggleUserFeature(u, fk)}
                                  className={`people-access-item${ov === true ? " is-on" : ov === false ? " is-off" : ""}`}
                                >
                                  <span>{FEATURE_LABELS[fk]}</span>
                                  <em>{ov === true ? "On" : ov === false ? "Off" : "Role default"}</em>
                                </button>
                              );
                            })}
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <details className="roles-fold">
        <summary>
          Roles and what they can do <span>{roles.length} roles</span>
        </summary>
        <div className="panel-stack" style={{ marginTop: "1rem" }}>
          <AddPanel label="+ New role" forceOpen={Boolean(editingSlug)} onClose={resetRoleForm}>
        <form onSubmit={handleSaveRole} className="card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
            <h3 style={{ marginTop: 0 }}>{editingSlug ? `Edit role · ${editingSlug}` : "New role"}</h3>
            {editingSlug && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={resetRoleForm}>
                Cancel Edit
              </button>
            )}
          </div>

          <div className="grid-2">
            <div className="field">
              <label htmlFor="rc-name">Display Name *</label>
              <input
                id="rc-name"
                required
                value={roleName}
                onChange={(e) => setRoleName(e.target.value)}
                placeholder="Treasurer, Outreach Lead..."
              />
            </div>
            <div className="field">
              <label htmlFor="rc-slug">Role Slug *</label>
              <input
                id="rc-slug"
                required
                disabled={Boolean(editingSlug)}
                value={roleSlug}
                onChange={(e) => setRoleSlug(e.target.value)}
                placeholder="treasurer"
              />
            </div>
          </div>

          <div className="field">
            <label htmlFor="rc-base">Chapter Data Scope (Base Role)</label>
            <select
              id="rc-base"
              value={roleBase}
              onChange={(e) => setRoleBase(e.target.value as BaseUserRole)}
            >
              <option value="core_admin">Global Ops (Core Admin — all chapters)</option>
              <option value="chapter_coordinator">Coordinator (one chapter, or all chapters if no chapter is set)</option>
              <option value="member">Personal / Learner Scoped (Member)</option>
            </select>
          </div>

          <div className="field">
            <label htmlFor="rc-desc">Description</label>
            <input
              id="rc-desc"
              value={roleDesc}
              onChange={(e) => setRoleDesc(e.target.value)}
              placeholder="What this role can access..."
            />
          </div>

          <div style={{ marginBottom: "1rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.45rem" }}>
              <strong style={{ fontSize: "0.86rem" }}>Role Permissions Matrix</strong>
              <div style={{ display: "flex", gap: "0.4rem" }}>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() =>
                    setRoleCaps(Object.fromEntries(ALL_FEATURES.map((k) => [k, true])) as FeatureMap)
                  }
                >
                  All On
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() =>
                    setRoleCaps(Object.fromEntries(ALL_FEATURES.map((k) => [k, false])) as FeatureMap)
                  }
                >
                  Clear All
                </button>
              </div>
            </div>
            <div className="grid-2" style={{ gap: "0.4rem" }}>
              {ALL_FEATURES.map((fk) => (
                <label
                  key={fk}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "0.45rem",
                    padding: "0.4rem 0.55rem",
                    background: "var(--stone)",
                    border: "1px solid var(--line)",
                    margin: 0,
                    fontSize: "0.82rem",
                    cursor: "pointer",
                  }}
                >
                  <input
                    type="checkbox"
                    checked={Boolean(roleCaps[fk])}
                    onChange={(e) => setRoleCaps((prev) => ({ ...prev, [fk]: e.target.checked }))}
                    style={{ width: "auto" }}
                  />
                  <span>
                    {FEATURE_LABELS[fk]} <code style={{ fontSize: "0.72rem" }}>({fk})</code>
                  </span>
                </label>
              ))}
            </div>
          </div>

          <button type="submit" disabled={savingRole} className="btn btn-primary btn-sm">
            {savingRole ? "Saving..." : editingSlug ? "Save Role Changes" : "Create Role"}
          </button>
        </form>
          </AddPanel>
        <div className="card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", flexWrap: "wrap", marginBottom: "0.75rem" }}>
            <div>
              <h3 style={{ margin: 0 }}>Roles and what they can do ({roles.length})</h3>
              <p style={{ margin: 0, fontSize: "0.84rem" }}>Each role switches sections of GeoHive on or off. Edit a role to change it for everyone who has it.</p>
            </div>
          </div>

          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Role</th>
                  <th>Scope &amp; Users</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {roles.map((r) => {
                  const caps = buildFullRoleCapabilities(r.capabilities_json, r.base_role);
                  const enabled = ALL_FEATURES.filter((k) => caps[k]);
                  return (
                    <tr key={r.slug}>
                      <td>
                        <strong>{r.name}</strong>{" "}
                        <span className="mono tag">{r.slug}</span>{" "}
                        {r.is_system === 1 && <span className="tag tag--ok">system</span>}
                        {r.description && (
                          <div style={{ fontSize: "0.78rem", color: "var(--ink-soft)", marginTop: "0.2rem" }}>
                            {r.description}
                          </div>
                        )}
                        <div style={{ display: "flex", gap: "0.22rem", flexWrap: "wrap", marginTop: "0.35rem" }}>
                          {enabled.map((fk) => (
                            <span key={fk} className="tag mono" style={{ fontSize: "0.66rem" }}>
                              {fk}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="mono" style={{ fontSize: "0.78rem" }}>
                        <div>{r.base_role}</div>
                        <div style={{ color: "var(--ink-soft)" }}>{r.user_count ?? 0} user(s)</div>
                      </td>
                      <td>
                        <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => startEditRole(r)}>
                            Edit
                          </button>
                          {r.is_system === 0 && (
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() => handleDeleteRole(r.slug)}
                            >
                              Delete
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        </div>
      </details>
    </div>
  );
}
