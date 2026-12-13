import type {
  FinanceCadence,
  FinanceEntryKind,
  FinanceEntryRecord,
  FinancePersonRecord,
  FinancePermission,
  FinancePortfolioGrantRecord,
  FinancePortfolioRecord,
} from "./types";

export type PortfolioWithPerm = FinancePortfolioRecord & { myPermission: FinancePermission };
export type GrantWithUser = FinancePortfolioGrantRecord & { user_email: string; user_name: string };

export const PERMISSION_RANK: Record<FinancePermission, number> = {
  viewer: 1,
  submitter: 2,
  approver: 3,
  manager: 4,
};

export function hasPortfolioPermission(
  granted: FinancePermission | null | undefined,
  required: FinancePermission,
): boolean {
  if (!granted) return false;
  return (PERMISSION_RANK[granted] ?? 0) >= PERMISSION_RANK[required];
}

export function isFinanceGrantActive(
  grant: Pick<FinancePortfolioGrantRecord, "expires_at">,
  nowMs = Date.now(),
): boolean {
  if (!grant.expires_at) return true;
  const ts = Date.parse(grant.expires_at);
  // Fail closed on unparseable stored expiry dates.
  return !Number.isNaN(ts) && ts > nowMs;
}

export function isInflowEntryKind(kind: FinanceEntryKind): boolean {
  return kind === "event_grant" || kind === "inflow";
}

// Pure ledger display helpers for FinancePanel (extracted so they are unit-testable).

export function openRecurringBills(entries: FinanceEntryRecord[]): FinanceEntryRecord[] {
  return entries.filter(
    (e) => e.is_recurring === 1 && e.status !== "paid" && e.status !== "cancelled" && e.status !== "rejected",
  );
}

export function filterFinanceEntries(
  entries: FinanceEntryRecord[],
  filters: { portfolioId: string; kind: string; personId?: string },
): FinanceEntryRecord[] {
  return entries.filter((e) => {
    if (filters.portfolioId !== "all" && e.portfolio_id !== filters.portfolioId) return false;
    if (filters.kind !== "all" && e.entry_kind !== filters.kind) return false;
    if (filters.personId && filters.personId !== "all") {
      const people = [
        e.assigned_to_user_id,
        e.executor_user_id,
        e.beneficiary_user_id,
        e.submitted_by,
        e.approved_by,
      ];
      if (!people.includes(filters.personId)) return false;
    }
    return true;
  });
}

/**
 * The user accountable for an entry: the responsible assignee when set,
 * otherwise the submitter (pre-0018/legacy entries have no assignee).
 */
export function responsibleUserId(entry: FinanceEntryRecord): string | null {
  return entry.assigned_to_user_id ?? entry.submitted_by ?? null;
}

export interface ResponsibleRollup {
  personId: string | null;
  portfolioId: string;
  currency: string;
  paidMinor: number;
  committedMinor: number;
  inflowMinor: number;
  entryCount: number;
}

/**
 * "Who spent what, in which project": totals grouped by responsible assignee
 * (falling back to the submitter) × portfolio × currency. Rejected/cancelled
 * entries are excluded; inflows count separately from paid/committed outflows.
 */
export function computeResponsibleRollups(entries: FinanceEntryRecord[]): ResponsibleRollup[] {
  const byKey = new Map<string, ResponsibleRollup>();
  for (const e of entries) {
    if (e.status === "rejected" || e.status === "cancelled") continue;
    const personId = responsibleUserId(e);
    const currency = normalizeCurrencyCode(e.currency);
    const key = `${personId ?? ""}|${e.portfolio_id}|${currency}`;
    const bucket =
      byKey.get(key) ??
      ({
        personId,
        portfolioId: e.portfolio_id,
        currency,
        paidMinor: 0,
        committedMinor: 0,
        inflowMinor: 0,
        entryCount: 0,
      } satisfies ResponsibleRollup);
    if (isInflowEntryKind(e.entry_kind)) {
      if (e.status === "approved" || e.status === "paid") bucket.inflowMinor += e.amount_minor;
    } else if (e.status === "paid") {
      bucket.paidMinor += e.amount_minor;
    } else {
      bucket.committedMinor += e.amount_minor;
    }
    bucket.entryCount += 1;
    byKey.set(key, bucket);
  }
  return [...byKey.values()].sort(
    (a, b) =>
      a.currency.localeCompare(b.currency) ||
      (a.personId ?? "").localeCompare(b.personId ?? "") ||
      a.portfolioId.localeCompare(b.portfolioId),
  );
}

export function financePersonLabel(
  person: Pick<FinancePersonRecord, "email" | "display_name"> | null | undefined,
  fallbackId?: string | null,
): string {
  if (person) return person.display_name?.trim() || person.email || fallbackId || "Unknown user";
  return fallbackId ? `User ${fallbackId.slice(0, 8)}` : "Unassigned";
}

export function advanceRecurringDueDate(isoDate: string | null | undefined, cadence: FinanceCadence): string | null {
  if (cadence === "none") return null;
  const base = isoDate && !Number.isNaN(Date.parse(isoDate)) ? new Date(isoDate) : new Date();
  const next = new Date(base.getTime());
  if (cadence === "monthly") {
    next.setUTCMonth(next.getUTCMonth() + 1);
  } else if (cadence === "quarterly") {
    next.setUTCMonth(next.getUTCMonth() + 3);
  } else if (cadence === "annual") {
    next.setUTCFullYear(next.getUTCFullYear() + 1);
  }
  return next.toISOString();
}

export interface PortfolioRollup {
  portfolioId: string;
  currency: string;
  budgetMinor: number;
  directPaidMinor: number;
  directCommittedMinor: number;
  directInflowMinor: number;
  linkedChildPaidMinor: number;
  linkedChildCommittedMinor: number;
  linkedChildInflowMinor: number;
  effectiveRemainingMinor: number;
}

export function computePortfolioRollups(
  portfolios: FinancePortfolioRecord[],
  entries: FinanceEntryRecord[],
): Map<string, PortfolioRollup> {
  const byId = new Map<string, FinancePortfolioRecord>();
  const childrenMap = new Map<string, string[]>();
  const direct = new Map<string, { paid: number; committed: number; inflow: number }>();

  for (const p of portfolios) {
    byId.set(p.id, p);
    direct.set(p.id, { paid: 0, committed: 0, inflow: 0 });
    if (p.parent_portfolio_id) {
      const list = childrenMap.get(p.parent_portfolio_id) ?? [];
      list.push(p.id);
      childrenMap.set(p.parent_portfolio_id, list);
    }
  }

  for (const e of entries) {
    const bucket = direct.get(e.portfolio_id);
    if (!bucket) continue;
    // Entries carry their own currency: never mix a foreign-currency entry
    // into a portfolio's minor-unit totals.
    const owner = byId.get(e.portfolio_id);
    if (owner && normalizeCurrencyCode(e.currency) !== normalizeCurrencyCode(owner.currency)) continue;
    if (e.status === "rejected" || e.status === "cancelled") continue;

    if (isInflowEntryKind(e.entry_kind)) {
      if (e.status === "approved" || e.status === "paid") {
        bucket.inflow += e.amount_minor;
      }
    } else if (e.status === "paid") {
      bucket.paid += e.amount_minor;
    } else if (e.status === "pending" || e.status === "approved") {
      bucket.committed += e.amount_minor;
    }
  }

  const collectDescendants = (rootId: string): string[] => {
    const visited = new Set<string>([rootId]);
    const stack = [...(childrenMap.get(rootId) ?? [])];
    const descendants: string[] = [];
    while (stack.length > 0) {
      const curr = stack.pop()!;
      if (visited.has(curr)) continue;
      visited.add(curr);
      descendants.push(curr);
      for (const childId of childrenMap.get(curr) ?? []) {
        if (!visited.has(childId)) stack.push(childId);
      }
    }
    return descendants;
  };

  const result = new Map<string, PortfolioRollup>();
  for (const p of portfolios) {
    const d = direct.get(p.id) ?? { paid: 0, committed: 0, inflow: 0 };
    let childPaid = 0;
    let childCommitted = 0;
    let childInflow = 0;

    for (const cid of collectDescendants(p.id)) {
      const cp = byId.get(cid);
      const cd = direct.get(cid);
      // Roll up matching currency sub-portfolios to avoid mixing INR + USD integers directly
      if (cp && cd && cp.currency.toUpperCase() === p.currency.toUpperCase()) {
        childPaid += cd.paid;
        childCommitted += cd.committed;
        childInflow += cd.inflow;
      }
    }

    const totalBudget = p.budget_minor + d.inflow + childInflow;
    const totalBurn = d.paid + d.committed + childPaid + childCommitted;

    result.set(p.id, {
      portfolioId: p.id,
      currency: p.currency,
      budgetMinor: p.budget_minor,
      directPaidMinor: d.paid,
      directCommittedMinor: d.committed,
      directInflowMinor: d.inflow,
      linkedChildPaidMinor: childPaid,
      linkedChildCommittedMinor: childCommitted,
      linkedChildInflowMinor: childInflow,
      effectiveRemainingMinor: totalBudget - totalBurn,
    });
  }

  return result;
}

export function normalizeCurrencyCode(raw: string | null | undefined): string {
  const clean = (raw || "USD").trim().toUpperCase();
  return /^[A-Z]{3}$/.test(clean) ? clean : "USD";
}

export function formatMinorCurrency(amountMinor: number, currency = "USD"): string {
  const major = (amountMinor / 100).toFixed(2);
  return `${normalizeCurrencyCode(currency)} ${major}`;
}
