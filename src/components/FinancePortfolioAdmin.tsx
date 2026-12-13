import type {
  EventRecord,
  FinancePermission,
  FinancePersonRecord,
  FinancePortfolioKind,
} from "../lib/types";
import type { GlobalGrantWithUser, GrantWithUser, PortfolioWithPerm } from "../lib/finance";

type EventOption = Pick<EventRecord, "id" | "slug" | "title" | "chapter_code" | "starts_at">;

interface Props {
  portfolios: PortfolioWithPerm[];
  managedPortfolios: PortfolioWithPerm[];
  events: EventOption[];
  rosterUsers: FinancePersonRecord[];
  grants: GrantWithUser[];
  links: Array<{ id: string }>;
  portfolioMap: Map<string, PortfolioWithPerm>;
  pfName: string;
  setPfName: (v: string) => void;
  pfKind: FinancePortfolioKind;
  setPfKind: (v: FinancePortfolioKind) => void;
  pfParentId: string;
  setPfParentId: (v: string) => void;
  pfChapter: string;
  setPfChapter: (v: string) => void;
  pfEventId: string;
  setPfEventId: (v: string) => void;
  pfCurrency: string;
  setPfCurrency: (v: string) => void;
  pfBudgetMajor: string;
  setPfBudgetMajor: (v: string) => void;
  grantPortfolioId: string;
  setGrantPortfolioId: (v: string) => void;
  grantUserId: string;
  setGrantUserId: (v: string) => void;
  grantPerm: FinancePermission;
  setGrantPerm: (v: FinancePermission) => void;
  linkSourceId: string;
  setLinkSourceId: (v: string) => void;
  linkTargetId: string;
  setLinkTargetId: (v: string) => void;
  linkType: "linked" | "grant_source" | "co_funded";
  setLinkType: (v: "linked" | "grant_source" | "co_funded") => void;
  onCreatePortfolio: (e: React.SyntheticEvent<HTMLFormElement>) => void;
  onGrantSubmit: (e: React.SyntheticEvent<HTMLFormElement>) => void;
  onLinkSubmit: (e: React.SyntheticEvent<HTMLFormElement>) => void;
  onReloadFinance: () => Promise<void>;
  isCoreAdmin: boolean;
  globalGrants: GlobalGrantWithUser[];
  globalUserId: string;
  setGlobalUserId: (v: string) => void;
  globalExpiresAt: string;
  setGlobalExpiresAt: (v: string) => void;
  onGlobalGrantSubmit: (e: React.SyntheticEvent<HTMLFormElement>) => void;
  onRemoveGlobalGrant: (userId: string) => Promise<void>;
}

export default function FinancePortfolioAdmin(props: Props) {
  const {
    portfolios, managedPortfolios, events, rosterUsers, grants, links, portfolioMap,
    pfName, setPfName, pfKind, setPfKind, pfParentId, setPfParentId, pfChapter, setPfChapter,
    pfEventId, setPfEventId, pfCurrency, setPfCurrency, pfBudgetMajor, setPfBudgetMajor,
    grantPortfolioId, setGrantPortfolioId, grantUserId, setGrantUserId, grantPerm, setGrantPerm,
    linkSourceId, setLinkSourceId, linkTargetId, setLinkTargetId, linkType, setLinkType,
    onCreatePortfolio, onGrantSubmit, onLinkSubmit, onReloadFinance,
    isCoreAdmin, globalGrants, globalUserId, setGlobalUserId, globalExpiresAt, setGlobalExpiresAt,
    onGlobalGrantSubmit, onRemoveGlobalGrant,
  } = props;

  return (
        <div className="grid-2" style={{ alignItems: "start" }}>
          <form onSubmit={onCreatePortfolio} className="card">
            <h3 style={{ marginTop: 0 }}>Create / Link Budget Portfolio</h3>
            <div className="grid-2">
              <div className="field">
                <label htmlFor="pf-name">Portfolio Name *</label>
                <input
                  id="pf-name"
                  required
                  value={pfName}
                  onChange={(e) => setPfName(e.target.value)}
                  placeholder="Global Infrastructure / India Grants"
                />
              </div>
              <div className="field">
                <label htmlFor="pf-kind">Portfolio Kind</label>
                <select
                  id="pf-kind"
                  value={pfKind}
                  onChange={(e) => setPfKind(e.target.value as FinancePortfolioKind)}
                >
                  <option value="operations">Operations</option>
                  <option value="chapter">Chapter Budget</option>
                  <option value="event_grant">Event Grant</option>
                  <option value="infrastructure">Infrastructure / Bills</option>
                  <option value="program">Program</option>
                </select>
              </div>
            </div>

            <div className="grid-3">
              <div className="field">
                <label htmlFor="pf-cur">Currency</label>
                <input
                  id="pf-cur"
                  maxLength={3}
                  value={pfCurrency}
                  onChange={(e) => setPfCurrency(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="pf-bud">Initial Budget</label>
                <input
                  id="pf-bud"
                  type="number"
                  step="0.01"
                  min="0"
                  value={pfBudgetMajor}
                  onChange={(e) => setPfBudgetMajor(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="pf-chap">Chapter ISO-2</label>
                <input
                  id="pf-chap"
                  maxLength={2}
                  value={pfChapter}
                  onChange={(e) => setPfChapter(e.target.value)}
                  placeholder="in, ca..."
                />
              </div>
            </div>

            <div className="grid-2">
              <div className="field">
                <label htmlFor="pf-parent">Parent Portfolio (rollup link)</label>
                <select
                  id="pf-parent"
                  value={pfParentId}
                  onChange={(e) => setPfParentId(e.target.value)}
                >
                  <option value="">-- Top-Level --</option>
                  {managedPortfolios.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="pf-ev">Linked Event (optional)</label>
                <select
                  id="pf-ev"
                  value={pfEventId}
                  onChange={(e) => setPfEventId(e.target.value)}
                >
                  <option value="">-- None --</option>
                  {events.map((ev) => (
                    <option key={ev.id} value={ev.id}>{ev.title}</option>
                  ))}
                </select>
              </div>
            </div>

            <button type="submit" className="btn btn-primary btn-sm">
              Create Portfolio
            </button>
          </form>

          {managedPortfolios.length > 0 && (
            <div className="card">
              <h3 style={{ marginTop: 0 }}>Surgical Portfolio RBAC &amp; Cross-Links</h3>

              <form onSubmit={onGrantSubmit} style={{ marginBottom: "1.15rem" }}>
                <div className="grid-3">
                  <div className="field">
                    <label htmlFor="gr-pf">Portfolio</label>
                    <select id="gr-pf" value={grantPortfolioId} onChange={(e) => setGrantPortfolioId(e.target.value)}>
                      {managedPortfolios.map((p) => (
                        <option key={p.id} value={p.id}>{p.name}</option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="gr-usr">User</label>
                    <select id="gr-usr" value={grantUserId} onChange={(e) => setGrantUserId(e.target.value)}>
                      <option value="">Select user...</option>
                      {rosterUsers.map((u) => (
                        <option key={u.id} value={u.id}>{u.display_name} ({u.email})</option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="gr-perm">Scope</label>
                    <select id="gr-perm" value={grantPerm} onChange={(e) => setGrantPerm(e.target.value as FinancePermission)}>
                      <option value="viewer">Viewer</option>
                      <option value="submitter">Submitter</option>
                      <option value="approver">Approver</option>
                      <option value="manager">Manager</option>
                    </select>
                  </div>
                </div>
                <button type="submit" disabled={!grantPortfolioId || !grantUserId} className="btn btn-primary btn-sm">
                  Assign Portfolio Grant
                </button>
              </form>

              {grants.length > 0 && (
                <ul style={{ paddingLeft: "1.15rem", fontSize: "0.8rem", marginBottom: "1.15rem" }}>
                  {grants.map((g) => (
                    <li key={g.id} className="mono" style={{ marginBottom: "0.3rem" }}>
                      {portfolioMap.get(g.portfolio_id)?.name}: {g.user_name} ({g.permission}){" "}
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={async () => {
                          await fetch("/api/finance/portfolios", {
                            method: "PATCH",
                            headers: { "content-type": "application/json" },
                            body: JSON.stringify({
                              action: "remove_grant",
                              portfolioId: g.portfolio_id,
                              userId: g.user_id,
                            }),
                          });
                          await onReloadFinance();
                        }}
                      >
                        Revoke
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              {managedPortfolios.length > 1 && (
                <form onSubmit={onLinkSubmit} style={{ borderTop: "1px solid var(--line)", paddingTop: "0.9rem" }}>
                  <h4 style={{ marginTop: 0 }}>Cross-Link Portfolios ({links.length})</h4>
                  <div className="grid-3">
                    <div className="field">
                      <label htmlFor="lk-src">Source</label>
                      <select id="lk-src" value={linkSourceId} onChange={(e) => setLinkSourceId(e.target.value)}>
                        {managedPortfolios.map((p) => (
                          <option key={p.id} value={p.id}>{p.name}</option>
                        ))}
                      </select>
                    </div>
                    <div className="field">
                      <label htmlFor="lk-tgt">Target</label>
                      <select id="lk-tgt" value={linkTargetId} onChange={(e) => setLinkTargetId(e.target.value)}>
                        <option value="">Select target...</option>
                        {portfolios
                          .filter((p) => p.id !== linkSourceId)
                          .map((p) => (
                            <option key={p.id} value={p.id}>{p.name}</option>
                          ))}
                      </select>
                    </div>
                    <div className="field">
                      <label htmlFor="lk-type">Relation</label>
                      <select
                        id="lk-type"
                        value={linkType}
                        onChange={(e) => setLinkType(e.target.value as "linked" | "grant_source" | "co_funded")}
                      >
                        <option value="linked">Linked</option>
                        <option value="grant_source">Grant Source</option>
                        <option value="co_funded">Co-Funded</option>
                      </select>
                    </div>
                  </div>
                  <button type="submit" disabled={!linkTargetId} className="btn btn-ghost btn-sm">
                    Link Portfolios
                  </button>
                </form>
              )}
            </div>
          )}

        {isCoreAdmin && (
          <div className="card">
            <h3 style={{ marginTop: 0 }}>Global Finance Viewers (Read-Only)</h3>
            <p style={{ fontSize: "0.78rem", color: "var(--ink-soft)", marginTop: 0 }}>
              Core-Admin-granted read-only visibility across every active portfolio (the global
              register) — no submit, approve, pay, or admin rights.
            </p>
            <form onSubmit={onGlobalGrantSubmit} style={{ marginBottom: "1.15rem" }}>
              <div className="grid-2">
                <div className="field">
                  <label htmlFor="gg-usr">User</label>
                  <select id="gg-usr" value={globalUserId} onChange={(e) => setGlobalUserId(e.target.value)}>
                    <option value="">Select user...</option>
                    {rosterUsers.map((u) => (
                      <option key={u.id} value={u.id}>{u.display_name} ({u.email})</option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="gg-exp">Expiry (optional)</label>
                  <input
                    id="gg-exp"
                    type="date"
                    value={globalExpiresAt}
                    onChange={(e) => setGlobalExpiresAt(e.target.value)}
                  />
                </div>
              </div>
              <button type="submit" disabled={!globalUserId} className="btn btn-primary btn-sm">
                Assign Global Viewer
              </button>
            </form>
            {globalGrants.length > 0 && (
              <ul style={{ paddingLeft: "1.15rem", fontSize: "0.8rem", margin: 0 }}>
                {globalGrants.map((g) => (
                  <li key={g.id} className="mono" style={{ marginBottom: "0.3rem" }}>
                    {g.user_name} ({g.user_email})
                    {g.expires_at ? ` · expires ${g.expires_at.slice(0, 10)}` : " · no expiry"}
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => void onRemoveGlobalGrant(g.user_id)}
                    >
                      Revoke
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        </div>
  );
}
