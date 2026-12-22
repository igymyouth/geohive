import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ONBOARDING_GLOBAL_SCOPE,
  ONBOARDING_PLACEHOLDERS,
  suggestOnboardingMethod,
  type OnboardingMethod,
  type OnboardingTemplateSource,
  type OnboardingTemplateVariant,
  type OnboardingTemplates,
} from "../lib/onboarding";
import { hasAllChapterScope, isCoreAdmin as checkCoreAdmin } from "../lib/rbac";
import type { ChapterRecord, SessionUser } from "../lib/types";
import { isValidEmail } from "../lib/validation";

interface Props {
  user: SessionUser;
  chapters: ChapterRecord[];
  onBanner: (b: { kind: "ok" | "err"; text: string }) => void;
  onReloadMembers: () => Promise<void>;
}

interface OnboardingPerson {
  id: string;
  chapterCode: string;
  chapterName: string;
  fullName: string;
  roleTitle: string;
  institution: string;
  slug: string | null;
  published: boolean;
  isLead: boolean;
  contactEmail: string;
  suggestedMethod: OnboardingMethod;
  accountStatus: string | null;
  lastSent: { email: string; method: string; status: string; at: string } | null;
}

interface PeopleResponse {
  chapterCode: string;
  chapterName: string;
  scope?: string;
  people: OnboardingPerson[];
  summary: { total: number; ready: number; needsEmail: number; sentBefore: number };
}

interface TemplateResponse {
  chapterCode: string;
  chapterName: string;
  templates: OnboardingTemplates;
  sources: Record<OnboardingMethod, OnboardingTemplateSource>;
  globalTemplates: OnboardingTemplates;
  chapterOverride: Partial<OnboardingTemplates>;
  globalVersion: number;
  chapterVersion: number;
  hasChapterOverride: boolean;
}

interface SendResultRow {
  memberId: string;
  ok: boolean;
  skipped?: string;
  email?: string;
  method?: OnboardingMethod;
  emailSent?: boolean;
  warning?: string;
  error?: string;
}

const METHOD_LABELS: Record<OnboardingMethod, string> = {
  google: "Google sign-in",
  password: "Email + set password",
};

const SOURCE_LABELS: Record<OnboardingTemplateSource, string> = {
  chapter: "Chapter version",
  global: "Global template",
  default: "Built-in default",
};

const SEND_CHUNK = 25;

function cloneTemplates(t: OnboardingTemplates): OnboardingTemplates {
  return { google: { ...t.google }, password: { ...t.password } };
}

export default function OnboardingPanel({ user, chapters, onBanner, onReloadMembers }: Props) {
  const isCoreAdmin = checkCoreAdmin(user);
  // Core Admins and the I-GYM-wide lead coordinator (chapter-less
  // coordinator) may onboard any chapter; chapter coordinators own theirs.
  const allChapters = hasAllChapterScope(user);
  const chapterOptions = useMemo(
    () =>
      allChapters
        ? chapters
        : chapters.filter((c) => c.code.toLowerCase() === (user.chapterCode || "").toLowerCase()),
    [chapters, allChapters, user.chapterCode],
  );
  const [chapterCode, setChapterCode] = useState(
    user.chapterCode || chapterOptions[0]?.code || chapters[0]?.code || "",
  );
  // Global scope: everyone from every chapter in one list (all-chapter
  // scope only; the server re-checks and resolves each person's chapter).
  const isGlobal = chapterCode === ONBOARDING_GLOBAL_SCOPE;

  const [people, setPeople] = useState<OnboardingPerson[]>([]);
  const [summary, setSummary] = useState<PeopleResponse["summary"] | null>(null);
  const [chapterName, setChapterName] = useState("");
  const [loading, setLoading] = useState(false);
  const [emailDrafts, setEmailDrafts] = useState<Record<string, string>>({});
  const [methodDrafts, setMethodDrafts] = useState<Record<string, OnboardingMethod>>({});
  const [selected, setSelected] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const [progress, setProgress] = useState("");

  const [tpl, setTpl] = useState<TemplateResponse | null>(null);
  const [chapterDraft, setChapterDraft] = useState<OnboardingTemplates | null>(null);
  const [globalDraft, setGlobalDraft] = useState<OnboardingTemplates | null>(null);
  const [chapterTab, setChapterTab] = useState<OnboardingMethod>("google");
  const [globalTab, setGlobalTab] = useState<OnboardingMethod>("google");
  const [savingChapterTpl, setSavingChapterTpl] = useState(false);
  const [savingGlobalTpl, setSavingGlobalTpl] = useState(false);

  const loadAll = useCallback(async (code: string) => {
    if (!code) return;
    setLoading(true);
    try {
      const [peopleRes, tplRes] = await Promise.all([
        fetch(`/api/onboarding?chapter=${encodeURIComponent(code)}`),
        fetch(`/api/onboarding/template?chapter=${encodeURIComponent(code)}`),
      ]);
      const peopleData = (await peopleRes.json().catch(() => ({}))) as PeopleResponse & { error?: string };
      if (!peopleRes.ok) {
        onBanner({ kind: "err", text: peopleData.error || "Could not load onboarding people." });
        setPeople([]);
        return;
      }
      setPeople(peopleData.people || []);
      setSummary(peopleData.summary);
      setChapterName(peopleData.chapterName || code.toUpperCase());
      const emails: Record<string, string> = {};
      const methods: Record<string, OnboardingMethod> = {};
      for (const p of peopleData.people || []) {
        emails[p.id] = p.contactEmail || "";
        methods[p.id] = p.suggestedMethod;
      }
      setEmailDrafts(emails);
      setMethodDrafts(methods);
      setSelected([]);

      if (tplRes.ok) {
        const tplData = (await tplRes.json()) as TemplateResponse;
        setTpl(tplData);
        setChapterDraft(cloneTemplates(tplData.templates));
        setGlobalDraft(cloneTemplates(tplData.globalTemplates));
      }
    } finally {
      setLoading(false);
    }
  }, [onBanner]);

  useEffect(() => {
    void loadAll(chapterCode);
  }, [chapterCode, loadAll]);

  const emailFor = (p: OnboardingPerson) => (emailDrafts[p.id] ?? p.contactEmail ?? "").trim().toLowerCase();
  const readyPeople = useMemo(
    () => people.filter((p) => isValidEmail(emailFor(p))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [people, emailDrafts],
  );
  const selectedReady = useMemo(
    () => readyPeople.filter((p) => selected.includes(p.id)),
    [readyPeople, selected],
  );

  const sendItems = async (targets: OnboardingPerson[]) => {
    if (targets.length === 0 || !chapterCode) return;
    const googleCount = targets.filter((p) => (methodDrafts[p.id] || p.suggestedMethod) === "google").length;
    const passwordCount = targets.length - googleCount;
    const confirmed = window.confirm(
      `Send onboarding emails to ${targets.length} ${targets.length === 1 ? "person" : "people"} in ${chapterName || chapterCode.toUpperCase()}?\n\n` +
        `${googleCount} will be allowlisted for Google sign-in.\n` +
        `${passwordCount} will get a Firebase account plus password-reset and verification emails.\n\n` +
        "Each person is linked to their account as part of the send.",
    );
    if (!confirmed) return;

    setSending(true);
    const allResults: SendResultRow[] = [];
    try {
      for (let i = 0; i < targets.length; i += SEND_CHUNK) {
        const chunk = targets.slice(i, i + SEND_CHUNK);
        setProgress(`Sending ${Math.min(i + SEND_CHUNK, targets.length)} of ${targets.length}…`);
        const res = await fetch("/api/onboarding/send", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            chapterCode,
            items: chunk.map((p) => ({
              memberId: p.id,
              email: emailFor(p),
              method: methodDrafts[p.id] || p.suggestedMethod,
            })),
          }),
        });
        const data = (await res.json().catch(() => ({}))) as { results?: SendResultRow[]; error?: string };
        if (!res.ok) {
          onBanner({ kind: "err", text: data.error || `Onboarding send failed (HTTP ${res.status}).` });
          break;
        }
        allResults.push(...(data.results || []));
      }
    } finally {
      setSending(false);
      setProgress("");
    }

    const okRows = allResults.filter((r) => r.ok);
    const failedRows = allResults.filter((r) => !r.ok && !r.skipped);
    const linkedButUnsent = allResults.filter((r) => !r.ok && !r.skipped && r.emailSent === false);
    const firstError = [...failedRows, ...allResults.filter((r) => r.skipped)][0];
    onBanner({
      kind: failedRows.length === 0 ? "ok" : "err",
      text:
        `Onboarding: ${okRows.length} email(s) sent` +
        (linkedButUnsent.length > 0 ? `, ${linkedButUnsent.length} account(s) ready but email delivery failed (see Email Oracle)` : "") +
        (failedRows.length > linkedButUnsent.length ? `, ${failedRows.length - linkedButUnsent.length} failed` : "") +
        (firstError?.error ? ` — ${firstError.error}` : ""),
    });
    setSelected([]);
    await Promise.all([loadAll(chapterCode), onReloadMembers()]);
  };

  const saveChapterTemplate = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!chapterDraft || !chapterCode || isGlobal) return;
    setSavingChapterTpl(true);
    try {
      const res = await fetch(`/api/onboarding/template?chapter=${encodeURIComponent(chapterCode)}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          google: chapterDraft.google,
          password: chapterDraft.password,
          expectedVersion: tpl && tpl.chapterVersion > 0 ? tpl.chapterVersion : undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as TemplateResponse & { error?: string };
      if (!res.ok) {
        onBanner({ kind: "err", text: data.error || "Could not save the chapter template." });
        return;
      }
      onBanner({ kind: "ok", text: `Chapter onboarding template saved for ${chapterCode.toUpperCase()}.` });
      await loadAll(chapterCode);
    } finally {
      setSavingChapterTpl(false);
    }
  };

  const removeChapterOverride = async () => {
    if (!chapterCode || isGlobal) return;
    const confirmed = window.confirm(
      `Remove the ${chapterCode.toUpperCase()} chapter template? Sends will fall back to the global template.`,
    );
    if (!confirmed) return;
    setSavingChapterTpl(true);
    try {
      const res = await fetch(`/api/onboarding/template?chapter=${encodeURIComponent(chapterCode)}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ google: null, password: null }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        onBanner({ kind: "err", text: data.error || "Could not remove the chapter template." });
        return;
      }
      onBanner({ kind: "ok", text: "Chapter template removed — the global template applies again." });
      await loadAll(chapterCode);
    } finally {
      setSavingChapterTpl(false);
    }
  };

  const saveGlobalTemplate = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!globalDraft) return;
    setSavingGlobalTpl(true);
    try {
      const res = await fetch("/api/onboarding/global", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          google: globalDraft.google,
          password: globalDraft.password,
          expectedVersion: tpl && tpl.globalVersion > 0 ? tpl.globalVersion : undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        onBanner({ kind: "err", text: data.error || "Could not save the global template." });
        return;
      }
      onBanner({ kind: "ok", text: "Global onboarding template saved. Chapters without their own version use it." });
      await loadAll(chapterCode);
    } finally {
      setSavingGlobalTpl(false);
    }
  };

  const renderVariantEditor = (
    draft: OnboardingTemplates,
    update: (next: OnboardingTemplates) => void,
    tab: OnboardingMethod,
    setTab: (m: OnboardingMethod) => void,
    source: OnboardingTemplateSource | null,
    idPrefix: string,
  ) => {
    const variant: OnboardingTemplateVariant = draft[tab];
    const setVariant = (patch: Partial<OnboardingTemplateVariant>) =>
      update({ ...draft, [tab]: { ...variant, ...patch } });
    return (
      <div>
        <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap", alignItems: "center", marginBottom: "0.75rem" }}>
          {(["google", "password"] as OnboardingMethod[]).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setTab(m)}
              className={`btn btn-sm ${tab === m ? "btn-primary" : "btn-ghost"}`}
            >
              {METHOD_LABELS[m]}
            </button>
          ))}
          {source && <span className="tag mono">{SOURCE_LABELS[source]}</span>}
        </div>
        <div className="field">
          <label htmlFor={`${idPrefix}-subject`}>Subject</label>
          <input
            id={`${idPrefix}-subject`}
            value={variant.subject}
            maxLength={160}
            onChange={(e) => setVariant({ subject: e.target.value })}
          />
        </div>
        <div className="field">
          <label htmlFor={`${idPrefix}-body`}>Body (plain text)</label>
          <textarea
            id={`${idPrefix}-body`}
            className="mono"
            style={{ minHeight: "190px", fontSize: "0.8rem" }}
            value={variant.body}
            maxLength={4000}
            onChange={(e) => setVariant({ body: e.target.value })}
          />
          <p className="field-hint">
            Placeholders: {ONBOARDING_PLACEHOLDERS.map((ph) => (
              <code key={ph} style={{ marginRight: "0.35rem" }}>
                {`{{${ph}}}`}
              </code>
            ))}
            A line containing only the login URL becomes the sign-in button. GeoHive never sends passwords by
            email — password people set theirs via Firebase's reset link.
          </p>
        </div>
      </div>
    );
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
      <div className="card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", flexWrap: "wrap", marginBottom: "0.9rem" }}>
          <div>
            <h3 style={{ margin: 0 }}>
              Onboarding ({summary?.total ?? people.length} without an account)
            </h3>
            <p style={{ margin: 0, fontSize: "0.84rem" }}>
              Invite directory members into GeoHive. Gmail addresses are allowlisted for Google sign-in; other
              addresses get a Firebase account plus set-your-password emails. Sends use the templates below.
            </p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" disabled={loading} onClick={() => void loadAll(chapterCode)}>
            {loading ? "Loading…" : "Refresh"}
          </button>
        </div>

        <div className="grid-3" style={{ marginBottom: "0.9rem", alignItems: "end" }}>
          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="onboard-chapter">Chapter</label>
            <select
              id="onboard-chapter"
              value={chapterCode}
              disabled={!allChapters}
              onChange={(e) => setChapterCode(e.target.value)}
            >
              {allChapters && (
                <option value={ONBOARDING_GLOBAL_SCOPE}>Global — all chapters</option>
              )}
              {chapterOptions.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name} ({c.code.toUpperCase()})
                </option>
              ))}
              {chapterOptions.length === 0 && chapterCode && !isGlobal && (
                <option value={chapterCode}>{chapterCode.toUpperCase()}</option>
              )}
            </select>
          </div>
          <p className="mono" style={{ fontSize: "0.78rem", margin: "0 0 0.45rem" }}>
            {summary
              ? `${summary.ready} with an email · ${summary.needsEmail} need an email · ${summary.sentBefore} sent before`
              : ""}
          </p>
          <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap", justifyContent: "flex-end", marginBottom: "0.2rem" }}>
            <label style={{ display: "inline-flex", alignItems: "center", gap: "0.45rem", margin: 0, fontSize: "0.84rem" }}>
              <input
                type="checkbox"
                checked={readyPeople.length > 0 && selectedReady.length === readyPeople.length}
                onChange={(e) =>
                  setSelected(e.target.checked ? readyPeople.map((p) => p.id) : [])
                }
              />
              Select all ready ({readyPeople.length})
            </label>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={sending || selectedReady.length === 0}
              onClick={() => void sendItems(selectedReady)}
            >
              {sending ? progress || "Sending…" : `Send onboarding (${selectedReady.length})`}
            </button>
          </div>
        </div>

        {loading && people.length === 0 ? (
          <p style={{ fontSize: "0.88rem" }}>Loading members…</p>
        ) : people.length === 0 ? (
          <p style={{ fontSize: "0.88rem" }}>
            Everyone in {chapterName || "this chapter"} already has a GeoHive account linked. New directory
            members appear here as soon as they are added to the sheet.
          </p>
        ) : (
          <div className="table-wrap" style={{ maxHeight: "560px", overflowY: "auto" }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th aria-label="Select" />
                  <th>Member</th>
                  <th>Email</th>
                  <th>Method</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {people.map((p) => {
                  const email = emailFor(p);
                  const valid = isValidEmail(email);
                  const method = methodDrafts[p.id] || p.suggestedMethod;
                  return (
                    <tr key={p.id}>
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`Select ${p.fullName}`}
                          disabled={!valid || sending}
                          checked={selected.includes(p.id)}
                          onChange={(e) =>
                            setSelected((prev) =>
                              e.target.checked ? [...prev, p.id] : prev.filter((id) => id !== p.id),
                            )
                          }
                        />
                      </td>
                      <td>
                        <strong>{p.fullName}</strong>
                        <div style={{ fontSize: "0.76rem" }}>
                          {p.roleTitle}
                          {p.institution ? ` · ${p.institution}` : ""}
                          {p.isLead ? " · Lead" : ""}
                        </div>
                        {isGlobal && (
                          <div style={{ fontSize: "0.76rem" }}>
                            <span className="tag mono">{(p.chapterName || p.chapterCode || "").toUpperCase()}</span>
                          </div>
                        )}
                      </td>
                      <td>
                        <input
                          value={emailDrafts[p.id] ?? ""}
                          disabled={sending}
                          placeholder="name@example.org"
                          onChange={(e) => {
                            setEmailDrafts((prev) => ({ ...prev, [p.id]: e.target.value }));
                            // Re-suggest from the edited address (@gmail.com/@googlemail.com
                            // -> Google sign-in); a manual flip after editing still wins.
                            setMethodDrafts((prev) => ({
                              ...prev,
                              [p.id]: suggestOnboardingMethod(e.target.value),
                            }));
                          }}
                          className="mono"
                          style={{ minWidth: "170px", padding: "0.28rem 0.45rem", fontSize: "0.8rem" }}
                        />
                        {!valid && email && (
                          <div style={{ fontSize: "0.72rem", color: "var(--rust)" }}>Not a valid email</div>
                        )}
                      </td>
                      <td>
                        <select
                          value={method}
                          disabled={sending}
                          onChange={(e) =>
                            setMethodDrafts((prev) => ({ ...prev, [p.id]: e.target.value as OnboardingMethod }))
                          }
                          style={{ padding: "0.28rem 0.35rem", fontSize: "0.8rem" }}
                        >
                          {(["google", "password"] as OnboardingMethod[]).map((m) => (
                            <option key={m} value={m}>
                              {METHOD_LABELS[m]}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        {!valid ? (
                          <span className="tag tag--warn">Needs email</span>
                        ) : p.accountStatus === "suspended" ? (
                          <span className="tag tag--err">Suspended account</span>
                        ) : p.accountStatus ? (
                          <span className="tag tag--ok">Account exists ({p.accountStatus})</span>
                        ) : p.lastSent?.status === "sent" ? (
                          <span className="tag tag--ok">Sent {p.lastSent.at.slice(0, 10)}</span>
                        ) : p.lastSent ? (
                          <span className="tag tag--warn">Last send failed</span>
                        ) : (
                          <span className="tag">Ready</span>
                        )}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          disabled={!valid || sending}
                          onClick={() => void sendItems([p])}
                        >
                          Send
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {isCoreAdmin && globalDraft && (
        <form onSubmit={saveGlobalTemplate} className="card">
          <p className="eyebrow">Global</p>
          <h3 style={{ margin: "0.2rem 0 0.4rem" }}>Global onboarding template</h3>
          <p style={{ fontSize: "0.84rem", marginTop: 0 }}>
            Used by every chapter that has no chapter version of its own. Version{" "}
            <span className="mono">{tpl?.globalVersion ?? 0}</span>
            {tpl && tpl.globalVersion === 0 ? " (built-in defaults until first save)" : ""}.
          </p>
          {renderVariantEditor(globalDraft, setGlobalDraft, globalTab, setGlobalTab, null, "onboard-global")}
          <button type="submit" className="btn btn-primary btn-sm" disabled={savingGlobalTpl}>
            {savingGlobalTpl ? "Saving…" : "Save global template"}
          </button>
        </form>
      )}

      {chapterDraft && !isGlobal && (
        <form onSubmit={saveChapterTemplate} className="card">
          <p className="eyebrow">Chapter</p>
          <h3 style={{ margin: "0.2rem 0 0.4rem" }}>
            {chapterCode.toUpperCase()} chapter template
          </h3>
          <p style={{ fontSize: "0.84rem", marginTop: 0 }}>
            Chapter changes sit on top of the global template: saving writes this chapter's own version of both
            variants; removing it falls back to global/defaults per variant. Currently: Google from{" "}
            <span className="mono">{tpl ? SOURCE_LABELS[tpl.sources.google] : "…"}</span>, email/password from{" "}
            <span className="mono">{tpl ? SOURCE_LABELS[tpl.sources.password] : "…"}</span>.
          </p>
          {renderVariantEditor(
            chapterDraft,
            setChapterDraft,
            chapterTab,
            setChapterTab,
            tpl ? tpl.sources[chapterTab] : null,
            "onboard-chapter",
          )}
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
            <button type="submit" className="btn btn-primary btn-sm" disabled={savingChapterTpl}>
              {savingChapterTpl ? "Saving…" : `Save ${chapterCode.toUpperCase()} chapter version`}
            </button>
            {tpl?.hasChapterOverride && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={savingChapterTpl}
                onClick={() => void removeChapterOverride()}
              >
                Remove chapter version (use global)
              </button>
            )}
          </div>
        </form>
      )}
    </div>
  );
}
