import {
  financePersonLabel,
  formatMinorCurrency,
  hasPortfolioPermission,
  type PortfolioWithPerm,
} from "../lib/finance";
import type { FinanceEntryRecord, FinanceEntryStatus, FinancePersonRecord } from "../lib/types";

export interface FinanceEntryPersonPatch {
  assignedToUserId?: string | null;
  executorUserId?: string | null;
  beneficiaryUserId?: string | null;
}

interface Props {
  portfolios: PortfolioWithPerm[];
  visibleEntries: FinanceEntryRecord[];
  portfolioMap: Map<string, PortfolioWithPerm>;
  people: FinancePersonRecord[];
  filterPortfolio: string;
  setFilterPortfolio: (v: string) => void;
  filterKind: string;
  setFilterKind: (v: string) => void;
  filterPerson: string;
  setFilterPerson: (v: string) => void;
  onStatusChange: (entryId: string, status: FinanceEntryStatus) => void;
  onPersonChange: (entryId: string, patch: FinanceEntryPersonPatch) => void;
}

export default function FinanceLedgerCard({
  portfolios,
  visibleEntries,
  portfolioMap,
  people,
  filterPortfolio,
  setFilterPortfolio,
  filterKind,
  setFilterKind,
  filterPerson,
  setFilterPerson,
  onStatusChange,
  onPersonChange,
}: Props) {
  const peopleById = new Map(people.map((p) => [p.id, p]));

  const personSelect = (
    label: string,
    value: string | null,
    disabled: boolean,
    onChange: (userId: string | null) => void,
  ) => (
    <label style={{ display: "flex", alignItems: "center", gap: "0.35rem" }}>
      <span style={{ minWidth: "6.2rem" }}>{label}:</span>
      <select
        aria-label={label}
        value={value ?? ""}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value || null)}
        style={{ width: "auto", maxWidth: "11rem", fontSize: "0.75rem", padding: "0.15rem 0.3rem" }}
      >
        <option value="">— None —</option>
        {people.map((p) => (
          <option key={p.id} value={p.id}>
            {financePersonLabel(p, p.id)}
          </option>
        ))}
      </select>
    </label>
  );
  return (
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
              <select
                aria-label="Filter person"
                value={filterPerson}
                onChange={(e) => setFilterPerson(e.target.value)}
                style={{ width: "auto" }}
              >
                <option value="all">All People</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {financePersonLabel(p, p.id)}
                  </option>
                ))}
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
                          <div
                            className="mono"
                            style={{
                              fontSize: "0.74rem",
                              color: "var(--ink-soft)",
                              marginTop: "0.3rem",
                              display: "flex",
                              flexDirection: "column",
                              gap: "0.2rem",
                            }}
                          >
                            {personSelect("Responsible", entry.assigned_to_user_id, !canApprove, (v) =>
                              onPersonChange(entry.id, { assignedToUserId: v }),
                            )}
                            {personSelect("Executor", entry.executor_user_id, !canApprove, (v) =>
                              onPersonChange(entry.id, { executorUserId: v }),
                            )}
                            {personSelect("Beneficiary", entry.beneficiary_user_id, !canApprove, (v) =>
                              onPersonChange(entry.id, { beneficiaryUserId: v }),
                            )}
                            {entry.beneficiary_name && <span>Beneficiary: {entry.beneficiary_name}</span>}
                            <span>
                              Submitted by{" "}
                              {financePersonLabel(peopleById.get(entry.submitted_by ?? ""), entry.submitted_by)}
                              {entry.approved_by
                                ? ` · Approved by ${financePersonLabel(peopleById.get(entry.approved_by), entry.approved_by)}`
                                : ""}
                            </span>
                          </div>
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
                                onClick={() => onStatusChange(entry.id, "approved")}
                              >
                                Approve
                              </button>
                            )}
                            {canApprove && (entry.status === "pending" || entry.status === "approved") && (
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                onClick={() => onStatusChange(entry.id, "paid")}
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
  );
}
