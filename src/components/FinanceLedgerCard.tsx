import { useState } from "react";
import {
  financePersonLabel,
  formatMinorCurrency,
  hasPortfolioPermission,
  type PortfolioWithPerm,
} from "../lib/finance";
import type {
  FinanceEntryAllocationInput,
  FinanceEntryAllocationRecord,
  FinanceEntryRecord,
  FinanceEntryStatus,
  FinancePersonRecord,
} from "../lib/types";

export interface FinanceEntryPersonPatch {
  assignedToUserId?: string | null;
  executorUserId?: string | null;
  beneficiaryUserId?: string | null;
}

interface AllocationEditorProps {
  entry: FinanceEntryRecord;
  allocations: FinanceEntryAllocationRecord[];
  portfolios: PortfolioWithPerm[];
  onAllocationsChange: (entryId: string, allocations: FinanceEntryAllocationInput[] | null) => void;
}

/** Inline split editor: rows of portfolio + amount that must sum to the entry total before saving. */
function AllocationEditor({ entry, allocations, portfolios, onAllocationsChange }: AllocationEditorProps) {
  const submittable = portfolios.filter((p) => hasPortfolioPermission(p.myPermission, "submitter"));
  const [open, setOpen] = useState(allocations.length > 0);
  const [rows, setRows] = useState<Array<{ portfolioId: string; amountMajor: string }>>(() =>
    allocations.map((a) => ({ portfolioId: a.portfolio_id, amountMajor: (a.amount_minor / 100).toFixed(2) })),
  );

  if (!open) {
    return (
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        onClick={() => {
          if (rows.length === 0) {
            setRows([{ portfolioId: entry.portfolio_id, amountMajor: (entry.amount_minor / 100).toFixed(2) }]);
          }
          setOpen(true);
        }}
      >
        + Split across projects
      </button>
    );
  }

  const sumMinor = rows.reduce((total, r) => total + Math.round(Number(r.amountMajor || "0") * 100), 0);
  const distinct = new Set(rows.map((r) => r.portfolioId)).size === rows.length;
  const valid =
    rows.length > 0 && distinct && rows.every((r) => Number(r.amountMajor) > 0) && sumMinor === entry.amount_minor;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.3rem", marginTop: "0.2rem" }}>
      {rows.map((row, idx) => (
        <div key={idx} style={{ display: "flex", gap: "0.35rem", alignItems: "center" }}>
          <select
            aria-label={`Allocation portfolio ${idx + 1}`}
            value={row.portfolioId}
            onChange={(e) =>
              setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, portfolioId: e.target.value } : r)))
            }
            style={{ width: "auto", maxWidth: "10rem", fontSize: "0.75rem", padding: "0.15rem 0.3rem" }}
          >
            {submittable.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <input
            aria-label={`Allocation amount ${idx + 1}`}
            type="number"
            step="0.01"
            min="0.01"
            value={row.amountMajor}
            onChange={(e) =>
              setRows((prev) => prev.map((r, i) => (i === idx ? { ...r, amountMajor: e.target.value } : r)))
            }
            style={{ width: "6rem", fontSize: "0.75rem", padding: "0.15rem 0.3rem" }}
          />
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setRows((prev) => prev.filter((_, i) => i !== idx))}
          >
            Remove
          </button>
        </div>
      ))}
      <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() =>
            setRows((prev) => [...prev, { portfolioId: submittable[0]?.id ?? entry.portfolio_id, amountMajor: "" }])
          }
        >
          + Add slice
        </button>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={!valid}
          onClick={() =>
            onAllocationsChange(
              entry.id,
              rows.map((r) => ({
                portfolioId: r.portfolioId,
                amountMinor: Math.round(Number(r.amountMajor) * 100),
              })),
            )
          }
        >
          Save split
        </button>
        {allocations.length > 0 && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => onAllocationsChange(entry.id, null)}
          >
            Clear split
          </button>
        )}
      </div>
      {!valid && (
        <span style={{ fontSize: "0.72rem" }}>
          Slices must be distinct projects summing to {formatMinorCurrency(entry.amount_minor, entry.currency)}.
        </span>
      )}
    </div>
  );
}

interface Props {
  portfolios: PortfolioWithPerm[];
  visibleEntries: FinanceEntryRecord[];
  portfolioMap: Map<string, PortfolioWithPerm>;
  allocations: FinanceEntryAllocationRecord[];
  people: FinancePersonRecord[];
  filterPortfolio: string;
  setFilterPortfolio: (v: string) => void;
  filterKind: string;
  setFilterKind: (v: string) => void;
  filterPerson: string;
  setFilterPerson: (v: string) => void;
  onStatusChange: (entryId: string, status: FinanceEntryStatus) => void;
  onPersonChange: (entryId: string, patch: FinanceEntryPersonPatch) => void;
  onAllocationsChange: (entryId: string, allocations: FinanceEntryAllocationInput[] | null) => void;
}

export default function FinanceLedgerCard({
  portfolios,
  visibleEntries,
  portfolioMap,
  allocations,
  people,
  filterPortfolio,
  setFilterPortfolio,
  filterKind,
  setFilterKind,
  filterPerson,
  setFilterPerson,
  onStatusChange,
  onPersonChange,
  onAllocationsChange,
}: Props) {
  const peopleById = new Map(people.map((p) => [p.id, p]));
  const allocationsByEntry = new Map<string, FinanceEntryAllocationRecord[]>();
  for (const a of allocations) {
    const list = allocationsByEntry.get(a.entry_id) ?? [];
    list.push(a);
    allocationsByEntry.set(a.entry_id, list);
  }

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
                          {(allocationsByEntry.get(entry.id) ?? []).length > 0 && (
                            <div className="mono" style={{ fontSize: "0.74rem", marginTop: "0.3rem" }}>
                              Split:{" "}
                              {(allocationsByEntry.get(entry.id) ?? [])
                                .map(
                                  (a) =>
                                    `${portfolioMap.get(a.portfolio_id)?.name ?? a.portfolio_id} ${formatMinorCurrency(a.amount_minor, a.currency)}`,
                                )
                                .join(" · ")}
                            </div>
                          )}
                          {canApprove && (
                            <AllocationEditor
                              key={`${entry.id}:${(allocationsByEntry.get(entry.id) ?? []).map((a) => `${a.portfolio_id}:${a.amount_minor}`).join(",")}`}
                              entry={entry}
                              allocations={allocationsByEntry.get(entry.id) ?? []}
                              portfolios={portfolios}
                              onAllocationsChange={onAllocationsChange}
                            />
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
