import {
  financePersonLabel,
  formatMinorCurrency,
  type PortfolioWithPerm,
  type ResponsibleRollup,
} from "../lib/finance";
import type { FinancePersonRecord } from "../lib/types";

interface Props {
  rows: ResponsibleRollup[];
  people: FinancePersonRecord[];
  portfolioMap: Map<string, PortfolioWithPerm>;
}

export default function FinancePeopleCard({ rows, people, portfolioMap }: Props) {
  const peopleById = new Map(people.map((p) => [p.id, p]));
  const sorted = [...rows].sort((a, b) => {
    const aLabel = financePersonLabel(peopleById.get(a.personId ?? ""), a.personId);
    const bLabel = financePersonLabel(peopleById.get(b.personId ?? ""), b.personId);
    return (
      aLabel.localeCompare(bLabel) ||
      (portfolioMap.get(a.portfolioId)?.name ?? a.portfolioId).localeCompare(
        portfolioMap.get(b.portfolioId)?.name ?? b.portfolioId,
      )
    );
  });

  return (
    <div className="card">
      <h3 style={{ marginTop: 0 }}>Responsible Spending by Project ({sorted.length})</h3>
      <p style={{ marginTop: 0, fontSize: "0.78rem", color: "var(--ink-soft)" }}>
        Totals grouped by responsible assignee (falling back to the submitter when unassigned), per
        portfolio. Committed = pending/approved outflows not yet paid.
      </p>
      {sorted.length === 0 ? (
        <p style={{ margin: 0 }}>No finance entries to summarise yet.</p>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Responsible</th>
                <th>Project / Portfolio</th>
                <th>Paid</th>
                <th>Committed</th>
                <th>Grants / Inflow</th>
                <th>Entries</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((row) => (
                <tr key={`${row.personId ?? "none"}|${row.portfolioId}|${row.currency}`}>
                  <td>{financePersonLabel(peopleById.get(row.personId ?? ""), row.personId)}</td>
                  <td>{portfolioMap.get(row.portfolioId)?.name ?? row.portfolioId}</td>
                  <td className="mono">{formatMinorCurrency(row.paidMinor, row.currency)}</td>
                  <td className="mono">{formatMinorCurrency(row.committedMinor, row.currency)}</td>
                  <td className="mono">{formatMinorCurrency(row.inflowMinor, row.currency)}</td>
                  <td className="mono">{row.entryCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
