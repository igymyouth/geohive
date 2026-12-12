import { formatMinorCurrency, type PortfolioRollup, type PortfolioWithPerm } from "../lib/finance";

interface Props {
  portfolios: PortfolioWithPerm[];
  rollups: Record<string, PortfolioRollup>;
  portfolioMap: Map<string, PortfolioWithPerm>;
}

export default function FinancePortfoliosCard({ portfolios, rollups, portfolioMap }: Props) {
  return (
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
  );
}
