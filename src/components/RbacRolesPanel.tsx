import { useCallback, useEffect, useState } from "react";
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
  cms: "Chapter & members (and Reviews, Geo maps)",
  links: "Short links & QR",
  tlm: "Learning materials",
  media: "Photos & files",
  configs: "Settings",
  deploys: "Publish website",
  applications: "Applications & history",
  expenses: "Expenses & budgets (only portfolios they are given)",
  roles: "People & roles",
  email: "Write emails to attendees (sent after Core Admin approval)",
  profile: "My page & My outreach",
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

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.5rem" }}>
      {/* 1. Custom Roles & Capability Matrix */}
      <div className="grid-2" style={{ alignItems: "start" }}>
        <div className="card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", flexWrap: "wrap", marginBottom: "0.75rem" }}>
            <div>
              <h3 style={{ margin: 0 }}>Roles and what they can do ({roles.length})</h3>
              <p style={{ margin: 0, fontSize: "0.84rem" }}>
                Every role—including built-in templates—can be customized, or create new roles (e.g.{" "}
                <code>treasurer</code>, <code>content_lead</code>). Edit access itself requires the <code>roles</code>{" "}
                permission.
              </p>
            </div>
            <button type="button" className="btn btn-ghost btn-sm" onClick={resetRoleForm}>
              + New role
            </button>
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
      </div>

      {/* 2. Internal User Roster & Per-User Assignment */}
      <div className="grid-2" style={{ alignItems: "start" }}>
        <div className="card">
          <h3 style={{ marginTop: 0 }}>People who can sign in ({users.length})</h3>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Person &amp; extra access</th>
                  <th>Assigned Role / Chapter</th>
                  <th>Status &amp; Actions</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => {
                  const overrides = parseFeatureOverrides(u.feature_overrides_json);
                  const draft = userDrafts[u.id] || { role: u.role, chapterCode: u.chapter_code || "" };
                  const dirty =
                    draft.role !== u.role || (draft.chapterCode.trim() || "") !== (u.chapter_code || "");
                  return (
                    <tr key={u.id}>
                      <td>
                        <strong>{u.display_name}</strong>
                        <div className="mono" style={{ fontSize: "0.78rem" }}>{u.email}</div>
                        <div style={{ display: "flex", gap: "0.25rem", flexWrap: "wrap", marginTop: "0.35rem" }}>
                          {USER_OVERRIDE_KEYS.map((fk) => {
                            const ov = overrides[fk];
                            return (
                              <button
                                key={fk}
                                type="button"
                                title={`Click to cycle ${fk}: auto -> on -> off`}
                                onClick={() => handleToggleUserFeature(u, fk)}
                                className={`tag mono ${ov === true ? "tag--ok" : ov === false ? "tag--err" : ""}`}
                                style={{ cursor: "pointer", fontSize: "0.66rem", border: "1px solid var(--line)" }}
                              >
                                {fk}:{ov === true ? "on" : ov === false ? "off" : "auto"}
                              </button>
                            );
                          })}
                        </div>
                      </td>
                      <td>
                        <div style={{ display: "flex", flexDirection: "column", gap: "0.35rem" }}>
                          <select
                            value={draft.role}
                            onChange={(e) =>
                              setUserDrafts((prev) => ({
                                ...prev,
                                [u.id]: { ...draft, role: e.target.value },
                              }))
                            }
                            style={{ fontSize: "0.8rem", padding: "0.28rem 0.4rem" }}
                          >
                            {roles.map((r) => (
                              <option key={r.slug} value={r.slug}>
                                {r.name} ({r.slug})
                              </option>
                            ))}
                          </select>
                          <div style={{ display: "flex", gap: "0.3rem", alignItems: "center" }}>
                            <input
                              value={draft.chapterCode}
                              maxLength={2}
                              placeholder="ISO-2"
                              onChange={(e) =>
                                setUserDrafts((prev) => ({
                                  ...prev,
                                  [u.id]: { ...draft, chapterCode: e.target.value },
                                }))
                              }
                              style={{ width: "70px", fontSize: "0.78rem", padding: "0.25rem 0.4rem" }}
                            />
                            {dirty && (
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                onClick={() => handleSaveUserAssignment(u)}
                              >
                                Save
                              </button>
                            )}
                          </div>
                          <label
                            style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem", margin: 0, fontSize: "0.78rem" }}
                            title="When the role actually changes on Save, email this member about it (on by default)"
                          >
                            <input
                              type="checkbox"
                              checked={roleEmailToggles[u.id] !== false}
                              onChange={(e) =>
                                setRoleEmailToggles((prev) => ({ ...prev, [u.id]: e.target.checked }))
                              }
                            />
                            Email on role change
                          </label>
                        </div>
                      </td>
                      <td>
                        <div style={{ display: "flex", flexDirection: "column", gap: "0.35rem", alignItems: "flex-start" }}>
                          <span className={`tag ${u.status === "active" ? "tag--ok" : "tag--warn"}`}>
                            {u.status}
                          </span>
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
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <form onSubmit={handleInviteUser} className="card">
          <h3 style={{ marginTop: 0 }}>Invite someone</h3>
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
            Add to Allowlist
          </button>
        </form>
      </div>
    </div>
  );
}
