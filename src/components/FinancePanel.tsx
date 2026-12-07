import { useCallback, useEffect, useState } from "react";
import { formatMinorCurrency, hasPortfolioPermission, type PortfolioRollup } from "../lib/finance";
import { isCoreAdmin as checkCoreAdmin } from "../lib/rbac";
import type {
  DbUser,
  EventRecord,
  FinanceCadence,
  FinanceEntryKind,
  FinanceEntryRecord,
  FinanceEntryStatus,
  FinancePermission,
  FinancePortfolioGrantRecord,
  FinancePortfolioKind,
  FinancePortfolioLinkRecord,
  FinancePortfolioRecord,
  SessionUser,
} from "../lib/types";

interface Props {
  user: SessionUser;
  onBanner: (b: { kind: "ok" | "err"; text: string }) => void;
}

type PortfolioWithPerm = FinancePortfolioRecord & { myPermission: FinancePermission };
type GrantWithUser = FinancePortfolioGrantRecord & { user_email: string; user_name: string };

export default function FinancePanel({ user, onBanner }: Props) {
  const isCoreAdmin = checkCoreAdmin(user);
  const [portfolios, setPortfolios] = useState<PortfolioWithPerm[]>([]);
  const [entries, setEntries] = useState<FinanceEntryRecord[]>([]);
  const [links, setLinks] = useState<FinancePortfolioLinkRecord[]>([]);
  const [grants, setGrants] = useState<GrantWithUser[]>([]);
  const [rollups, setRollups] = useState<Record<string, PortfolioRollup>>({});
  const [events, setEvents] = useState<Array<Pick<EventRecord, "id" | "slug" | "title" | "chapter_code" | "starts_at">>>([]);
  const [rosterUsers, setRosterUsers] = useState<DbUser[]>([]);

  // Filter state
  const [filterPortfolio, setFilterPortfolio] = useState("all");
  const [filterKind, setFilterKind] = useState("all");

  // Entry submit form
  const [entryPortfolioId, setEntryPortfolioId] = useState("");
  const [entryKind, setEntryKind] = useState<FinanceEntryKind>("expense");
  const [entryTitle, setEntryTitle] = useState("");
  const [entryVendor, setEntryVendor] = useState("");
  const [entryCategory, setEntryCategory] = useState("operations");
  const [entryAmountMajor, setEntryAmountMajor] = useState("25.00");
  const [entryCadence, setEntryCadence] = useState<FinanceCadence>("none");
  const [entryDueAt, setEntryDueAt] = useState("");
  const [entryEventId, setEntryEventId] = useState("");
  const [entryNotes, setEntryNotes] = useState("");
  const [entryReceiptFile, setEntryReceiptFile] = useState<File | null>(null);

  // Portfolio create form
  const [pfName, setPfName] = useState("");
  const [pfKind, setPfKind] = useState<FinancePortfolioKind>("operations");
  const [pfParentId, setPfParentId] = useState("");
  const [pfChapter, setPfChapter] = useState("");
  const [pfEventId, setPfEventId] = useState("");
  const [pfCurrency, setPfCurrency] = useState("USD");
  const [pfBudgetMajor, setPfBudgetMajor] = useState("500.00");

  // Surgical grant form
  const [grantPortfolioId, setGrantPortfolioId] = useState("");
  const [grantUserId, setGrantUserId] = useState("");
  const [grantPerm, setGrantPerm] = useState<FinancePermission>("viewer");

  // Portfolio link form
  const [linkSourceId, setLinkSourceId] = useState("");
  const [linkTargetId, setLinkTargetId] = useState("");
  const [linkType, setLinkType] = useState<"linked" | "grant_source" | "co_funded">("linked");

  const loadFinance = useCallback(async () => {
    const res = await fetch("/api/finance");
    if (!res.ok) return;
    const data = (await res.json()) as {
      portfolios: PortfolioWithPerm[];
      entries: FinanceEntryRecord[];
      links: FinancePortfolioLinkRecord[];
      grants: GrantWithUser[];
      rollups: Record<string, PortfolioRollup>;
      events: Array<Pick<EventRecord, "id" | "slug" | "title" | "chapter_code" | "starts_at">>;
    };
    const pfs = data.portfolios || [];
    setPortfolios(pfs);
    setEntries(data.entries || []);
    setLinks(data.links || []);
    setGrants(data.grants || []);
    setRollups(data.rollups || {});
    setEvents(data.events || []);

    const firstSubmittable = pfs.find((p) => hasPortfolioPermission(p.myPermission, "submitter"));
    if (!entryPortfolioId && firstSubmittable) setEntryPortfolioId(firstSubmittable.id);
    const firstManaged = pfs.find((p) => hasPortfolioPermission(p.myPermission, "manager"));
    if (!grantPortfolioId && firstManaged) setGrantPortfolioId(firstManaged.id);
    if (!linkSourceId && firstManaged) setLinkSourceId(firstManaged.id);
  }, [entryPortfolioId, grantPortfolioId, linkSourceId]);

  useEffect(() => {
    loadFinance();
    if (isCoreAdmin) {
      fetch("/api/users")
        .then((r) => (r.ok ? r.json() : { users: [] }))
        .then((d: unknown) => setRosterUsers(((d as { users?: DbUser[] }).users) || []))
        .catch(() => {});
    }
  }, [loadFinance, isCoreAdmin]);

  const portfolioMap = new Map(portfolios.map((p) => [p.id, p]));
  const submittablePortfolios = portfolios.filter((p) => hasPortfolioPermission(p.myPermission, "submitter"));
  const managedPortfolios = portfolios.filter((p) => hasPortfolioPermission(p.myPermission, "manager"));
  const canCreatePortfolio = isCoreAdmin || managedPortfolios.length > 0;

  const upcomingBills = entries.filter(
    (e) => e.is_recurring === 1 && e.status !== "paid" && e.status !== "cancelled" && e.status !== "rejected",
  );

  const visibleEntries = entries.filter((e) => {
    if (filterPortfolio !== "all" && e.portfolio_id !== filterPortfolio) return false;
    if (filterKind !== "all" && e.entry_kind !== filterKind) return false;
    return true;
  });

  const handleCreatePortfolio = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    const budgetMinor = Math.round(Number(pfBudgetMajor || "0") * 100);
    const res = await fetch("/api/finance/portfolios", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: pfName,
        portfolioKind: pfKind,
        parentPortfolioId: pfParentId || null,
        chapterCode: pfChapter || null,
        eventId: pfEventId || null,
        currency: pfCurrency,
        budgetMinor,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string; portfolio?: FinancePortfolioRecord };
    if (!res.ok || !data.portfolio) {
      onBanner({ kind: "err", text: data.error || "Failed to create portfolio." });
      return;
    }
    setPfName("");
    setPfChapter("");
    onBanner({ kind: "ok", text: `Created portfolio "${data.portfolio.name}".` });
    await loadFinance();
  };

  const handleSubmitEntry = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!entryPortfolioId) return;
    const amountMinor = Math.round(Number(entryAmountMajor || "0") * 100);
    const res = await fetch("/api/finance/entries", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        portfolioId: entryPortfolioId,
        entryKind,
        title: entryTitle,
        vendorOrSource: entryVendor,
        category: entryCategory,
        amountMinor,
        isRecurring: entryKind === "recurring_bill" || entryCadence !== "none",
        cadence: entryKind === "recurring_bill" && entryCadence === "none" ? "monthly" : entryCadence,
        nextDueAt: entryDueAt || null,
        eventId: entryEventId || null,
        notes: entryNotes,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string; entry?: FinanceEntryRecord };
    if (!res.ok || !data.entry) {
      onBanner({ kind: "err", text: data.error || "Failed to record finance entry." });
      return;
    }

    if (entryReceiptFile) {
      const qs = new URLSearchParams({
        entryId: data.entry.id,
        filename: entryReceiptFile.name,
      });
      const recRes = await fetch(`/api/finance/receipt?${qs.toString()}`, {
        method: "PUT",
        headers: { "content-type": entryReceiptFile.type || "application/octet-stream" },
        body: entryReceiptFile,
      });
      if (!recRes.ok) {
        onBanner({ kind: "err", text: "Entry created, but receipt upload failed (check B2 setup)." });
      }
    }

    setEntryTitle("");
    setEntryVendor("");
    setEntryNotes("");
    setEntryReceiptFile(null);
    onBanner({ kind: "ok", text: `Saved ${entryKind.replace("_", " ")} "${data.entry.title}".` });
    await loadFinance();
  };

  const handleStatusChange = async (entryId: string, status: FinanceEntryStatus) => {
    const res = await fetch("/api/finance/entries", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: entryId, status, advanceCycle: true }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string; spawnedNextId?: string | null };
    if (!res.ok) {
      onBanner({ kind: "err", text: data.error || "Failed to update entry status." });
      return;
    }
    onBanner({
      kind: "ok",
      text: data.spawnedNextId
        ? `Marked paid and scheduled next recurring bill cycle.`
        : `Updated entry status to ${status}.`,
    });
    await loadFinance();
  };

  const handleGrantSubmit = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!grantPortfolioId || !grantUserId) return;
    const res = await fetch("/api/finance/portfolios", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        action: "upsert_grant",
        portfolioId: grantPortfolioId,
        userId: grantUserId,
        permission: grantPerm,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      onBanner({ kind: "err", text: data.error || "Failed to assign portfolio grant." });
      return;
    }
    onBanner({ kind: "ok", text: `Granted "${grantPerm}" access on portfolio.` });
    await loadFinance();
  };

  const handleLinkSubmit = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!linkSourceId || !linkTargetId) return;
    const res = await fetch("/api/finance/portfolios", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        action: "add_link",
        portfolioId: linkSourceId,
        targetPortfolioId: linkTargetId,
        linkType,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      onBanner({ kind: "err", text: data.error || "Failed to link portfolios." });
      return;
    }
    onBanner({ kind: "ok", text: "Linked portfolios cleanly." });
    await loadFinance();
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.5rem" }}>
      {upcomingBills.length > 0 && (
        <div className="notice">
          <strong>Upcoming / Open Recurring Bills ({upcomingBills.length}):</strong>{" "}
          {upcomingBills
            .slice(0, 4)
            .map((b) => `${b.title} (${formatMinorCurrency(b.amount_minor, b.currency)} · ${b.cadence})`)
            .join(" | ")}
        </div>
      )}

      <div className="card">
        <h3 style={{ marginTop: 0 }}>Scoped Finance Portfolios ({portfolios.length})</h3>
        {portfolios.length === 0 ? (
          <p style={{ margin: 0 }}>No expense portfolios created yet. Create a portfolio below to start tracking budgets and bills.</p>
        ) : (
          <div className="grid-2">
            {portfolios.map((pf) => {
              const r = rollups[pf.id];
              const parent = pf.parent_portfolio_id ? portfolioMap.get(pf.parent_portfolio_id) : null;
              return (
                <div key={pf.id} className="card" style={{ background: "var(--stone)" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem", flexWrap: "wrap" }}>
                    <strong>{pf.name}</strong>
                    <span className="tag mono">{pf.portfolio_kind} · {pf.myPermission}</span>
                  </div>
                  <div className="mono" style={{ fontSize: "0.8rem", marginTop: "0.4rem" }}>
                    Budget: {formatMinorCurrency(pf.budget_minor, pf.currency)} · Remaining:{" "}
                    <strong>{formatMinorCurrency(r?.effectiveRemainingMinor ?? pf.budget_minor, pf.currency)}</strong>
                  </div>
                  {r && (
                    <div className="mono" style={{ fontSize: "0.75rem", color: "var(--ink-soft)", marginTop: "0.25rem" }}>
                      Paid: {formatMinorCurrency(r.directPaidMinor + r.linkedChildPaidMinor, pf.currency)} · Committed:{" "}
                      {formatMinorCurrency(r.directCommittedMinor + r.linkedChildCommittedMinor, pf.currency)} · Grants/Inflow:{" "}
                      {formatMinorCurrency(r.directInflowMinor + r.linkedChildInflowMinor, pf.currency)}
                    </div>
                  )}
                  {(parent || pf.chapter_code) && (
                    <div className="mono" style={{ fontSize: "0.74rem", color: "var(--rust)", marginTop: "0.25rem" }}>
                      {parent ? `Parent: ${parent.name}` : ""}
                      {parent && pf.chapter_code ? " · " : ""}
                      {pf.chapter_code ? `Chapter: ${pf.chapter_code.toUpperCase()}` : ""}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="grid-2" style={{ alignItems: "start" }}>
        <div className="card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", flexWrap: "wrap", marginBottom: "0.75rem" }}>
            <h3 style={{ margin: 0 }}>Ledger ({visibleEntries.length})</h3>
            <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap" }}>
              <select
                aria-label="Filter portfolio"
                value={filterPortfolio}
                onChange={(e) => setFilterPortfolio(e.target.value)}
                style={{ width: "auto" }}
              >
                <option value="all">All Portfolios</option>
                {portfolios.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
              <select
                aria-label="Filter entry kind"
                value={filterKind}
                onChange={(e) => setFilterKind(e.target.value)}
                style={{ width: "auto" }}
              >
                <option value="all">All Kinds</option>
                <option value="recurring_bill">Recurring Bills</option>
                <option value="expense">Expenses</option>
                <option value="event_grant">Event Grants</option>
                <option value="inflow">Inflows</option>
                <option value="reimbursement">Reimbursements</option>
              </select>
            </div>
          </div>

          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Entry &amp; Portfolio</th>
                  <th>Amount</th>
                  <th>Status &amp; Actions</th>
                </tr>
              </thead>
              <tbody>
                {visibleEntries.length === 0 ? (
                  <tr>
                    <td colSpan={3}>No finance entries matching filter.</td>
                  </tr>
                ) : (
                  visibleEntries.map((entry) => {
                    const pf = portfolioMap.get(entry.portfolio_id);
                    const canApprove = hasPortfolioPermission(pf?.myPermission, "approver");
                    return (
                      <tr key={entry.id}>
                        <td>
                          <strong>{entry.title}</strong>
                          <div className="mono" style={{ fontSize: "0.75rem", color: "var(--ink-soft)" }}>
                            {pf?.name || entry.portfolio_id} · {entry.entry_kind}
                            {entry.is_recurring === 1 ? ` · ${entry.cadence}` : ""}
                            {entry.next_due_at ? ` · due ${entry.next_due_at.slice(0, 10)}` : ""}
                          </div>
                          {entry.vendor_or_source && (
                            <div style={{ fontSize: "0.78rem" }}>{entry.vendor_or_source}</div>
                          )}
                          {entry.receipt_object_key && (
                            <a
                              href={`/api/finance/receipt?entryId=${encodeURIComponent(entry.id)}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="mono"
                              style={{ fontSize: "0.74rem" }}
                            >
                              Receipt: {entry.receipt_filename || "view"} &#8599;
                            </a>
                          )}
                        </td>
                        <td className="mono">
                          {entry.entry_kind === "event_grant" || entry.entry_kind === "inflow" ? "+" : "-"}
                          {formatMinorCurrency(entry.amount_minor, entry.currency)}
                        </td>
                        <td>
                          <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap", alignItems: "center" }}>
                            <span
                              className={`tag ${
                                entry.status === "paid" || entry.status === "approved"
                                  ? "tag--ok"
                                  : entry.status === "rejected" || entry.status === "cancelled"
                                    ? "tag--err"
                                    : "tag--warn"
                              }`}
                            >
                              {entry.status}
                            </span>
                            {canApprove && entry.status === "pending" && (
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                onClick={() => handleStatusChange(entry.id, "approved")}
                              >
                                Approve
                              </button>
                            )}
                            {canApprove && (entry.status === "pending" || entry.status === "approved") && (
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                onClick={() => handleStatusChange(entry.id, "paid")}
                              >
                                Mark Paid
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {submittablePortfolios.length > 0 && (
          <form onSubmit={handleSubmitEntry} className="card">
            <h3 style={{ marginTop: 0 }}>Record Expense / Bill / Event Grant</h3>
            <div className="grid-2">
              <div className="field">
                <label htmlFor="fin-pf">Portfolio *</label>
                <select
                  id="fin-pf"
                  value={entryPortfolioId}
                  onChange={(e) => setEntryPortfolioId(e.target.value)}
                >
                  {submittablePortfolios.map((p) => (
                    <option key={p.id} value={p.id}>{p.name} ({p.currency})</option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="fin-kind">Entry Kind</label>
                <select
                  id="fin-kind"
                  value={entryKind}
                  onChange={(e) => setEntryKind(e.target.value as FinanceEntryKind)}
                >
                  <option value="expense">One-off Expense</option>
                  <option value="recurring_bill">Recurring Org Bill</option>
                  <option value="event_grant">Event Grant / Allocation (+)</option>
                  <option value="inflow">General Inflow / Sponsorship (+)</option>
                  <option value="reimbursement">Member Reimbursement</option>
                </select>
              </div>
            </div>

            <div className="field">
              <label htmlFor="fin-title">Description / Title *</label>
              <input
                id="fin-title"
                required
                value={entryTitle}
                onChange={(e) => setEntryTitle(e.target.value)}
                placeholder="Cloudflare / Domain renewal / Fieldtrip Micro-grant"
              />
            </div>

            <div className="grid-2">
              <div className="field">
                <label htmlFor="fin-amt">Amount *</label>
                <input
                  id="fin-amt"
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={entryAmountMajor}
                  onChange={(e) => setEntryAmountMajor(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="fin-vendor">Vendor / Grant Source</label>
                <input
                  id="fin-vendor"
                  value={entryVendor}
                  onChange={(e) => setEntryVendor(e.target.value)}
                  placeholder="Spaceship, Backblaze, IGEO..."
                />
              </div>
            </div>

            <div className="grid-2">
              <div className="field">
                <label htmlFor="fin-cad">Recurring Cadence</label>
                <select
                  id="fin-cad"
                  value={entryCadence}
                  onChange={(e) => setEntryCadence(e.target.value as FinanceCadence)}
                >
                  <option value="none">One-time</option>
                  <option value="monthly">Monthly</option>
                  <option value="quarterly">Quarterly</option>
                  <option value="annual">Annual</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="fin-due">Next Due / Grant Date</label>
                <input
                  id="fin-due"
                  type="date"
                  value={entryDueAt}
                  onChange={(e) => setEntryDueAt(e.target.value)}
                />
              </div>
            </div>

            <div className="grid-2">
              <div className="field">
                <label htmlFor="fin-cat">Category</label>
                <input
                  id="fin-cat"
                  value={entryCategory}
                  onChange={(e) => setEntryCategory(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="fin-ev">Linked Event (optional)</label>
                <select
                  id="fin-ev"
                  value={entryEventId}
                  onChange={(e) => setEntryEventId(e.target.value)}
                >
                  <option value="">-- None --</option>
                  {events.map((ev) => (
                    <option key={ev.id} value={ev.id}>{ev.title}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="field">
              <label htmlFor="fin-notes">Notes</label>
              <textarea id="fin-notes" value={entryNotes} onChange={(e) => setEntryNotes(e.target.value)} />
            </div>

            <div className="field">
              <label htmlFor="fin-rec">Private B2 Receipt (PDF / Image, optional)</label>
              <input
                id="fin-rec"
                type="file"
                accept="image/*,application/pdf"
                onChange={(e) => setEntryReceiptFile(e.target.files?.[0] || null)}
              />
            </div>

            <button type="submit" className="btn btn-primary btn-sm">
              Submit Finance Entry
            </button>
          </form>
        )}
      </div>

      {canCreatePortfolio && (
        <div className="grid-2" style={{ alignItems: "start" }}>
          <form onSubmit={handleCreatePortfolio} className="card">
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

              <form onSubmit={handleGrantSubmit} style={{ marginBottom: "1.15rem" }}>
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
                          await loadFinance();
                        }}
                      >
                        Revoke
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              {managedPortfolios.length > 1 && (
                <form onSubmit={handleLinkSubmit} style={{ borderTop: "1px solid var(--line)", paddingTop: "0.9rem" }}>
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
        </div>
      )}
    </div>
  );
}
