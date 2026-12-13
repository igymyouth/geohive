import { financePersonLabel, type PortfolioWithPerm } from "../lib/finance";
import type {
  EventRecord,
  FinanceCadence,
  FinanceEntryKind,
  FinancePersonRecord,
} from "../lib/types";

type EventOption = Pick<EventRecord, "id" | "slug" | "title" | "chapter_code" | "starts_at">;

interface Props {
  submittablePortfolios: PortfolioWithPerm[];
  people: FinancePersonRecord[];
  events: EventOption[];
  entryPortfolioId: string;
  setEntryPortfolioId: (v: string) => void;
  entryKind: FinanceEntryKind;
  setEntryKind: (v: FinanceEntryKind) => void;
  entryTitle: string;
  setEntryTitle: (v: string) => void;
  entryVendor: string;
  setEntryVendor: (v: string) => void;
  entryCategory: string;
  setEntryCategory: (v: string) => void;
  entryAmountMajor: string;
  setEntryAmountMajor: (v: string) => void;
  entryCadence: FinanceCadence;
  setEntryCadence: (v: FinanceCadence) => void;
  entryDueAt: string;
  setEntryDueAt: (v: string) => void;
  entryEventId: string;
  setEntryEventId: (v: string) => void;
  entryNotes: string;
  setEntryNotes: (v: string) => void;
  entryAssignedToId: string;
  setEntryAssignedToId: (v: string) => void;
  entryExecutorId: string;
  setEntryExecutorId: (v: string) => void;
  entryBeneficiaryId: string;
  setEntryBeneficiaryId: (v: string) => void;
  entryBeneficiaryName: string;
  setEntryBeneficiaryName: (v: string) => void;
  setEntryReceiptFile: (f: File | null) => void;
  onSubmit: (e: React.SyntheticEvent<HTMLFormElement>) => void;
}

export default function FinanceEntryForm(props: Props) {
  const {
    submittablePortfolios, people, events, entryPortfolioId, setEntryPortfolioId, entryKind, setEntryKind,
    entryTitle, setEntryTitle, entryVendor, setEntryVendor, entryCategory, setEntryCategory,
    entryAmountMajor, setEntryAmountMajor, entryCadence, setEntryCadence, entryDueAt, setEntryDueAt,
    entryEventId, setEntryEventId, entryNotes, setEntryNotes,
    entryAssignedToId, setEntryAssignedToId, entryExecutorId, setEntryExecutorId,
    entryBeneficiaryId, setEntryBeneficiaryId, entryBeneficiaryName, setEntryBeneficiaryName,
    setEntryReceiptFile, onSubmit,
  } = props;

  const peopleOptions = (emptyLabel: string) => (
    <>
      <option value="">{emptyLabel}</option>
      {people.map((p) => (
        <option key={p.id} value={p.id}>
          {financePersonLabel(p, p.id)}
        </option>
      ))}
    </>
  );

  return (
          <form onSubmit={onSubmit} className="card">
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

            <div className="grid-3">
              <div className="field">
                <label htmlFor="fin-responsible">Responsible (Assignee)</label>
                <select
                  id="fin-responsible"
                  value={entryAssignedToId}
                  onChange={(e) => setEntryAssignedToId(e.target.value)}
                >
                  {peopleOptions("Submitter (default)")}
                </select>
              </div>
              <div className="field">
                <label htmlFor="fin-executor">Executor</label>
                <select
                  id="fin-executor"
                  value={entryExecutorId}
                  onChange={(e) => setEntryExecutorId(e.target.value)}
                >
                  {peopleOptions("Submitter (default)")}
                </select>
              </div>
              <div className="field">
                <label htmlFor="fin-beneficiary">Beneficiary (System User)</label>
                <select
                  id="fin-beneficiary"
                  value={entryBeneficiaryId}
                  onChange={(e) => setEntryBeneficiaryId(e.target.value)}
                >
                  {peopleOptions("— None —")}
                </select>
              </div>
            </div>

            <div className="field">
              <label htmlFor="fin-beneficiary-name">Beneficiary Name (external person / group, optional)</label>
              <input
                id="fin-beneficiary-name"
                value={entryBeneficiaryName}
                onChange={(e) => setEntryBeneficiaryName(e.target.value)}
                placeholder="School, chapter group, external recipient…"
              />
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
  );
}
