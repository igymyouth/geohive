import { useCallback, useEffect, useState } from "react";
import {
  filterFinanceEntries,
  formatMinorCurrency,
  hasPortfolioPermission,
  openRecurringBills,
  type GrantWithUser,
  type PortfolioRollup,
  type PortfolioWithPerm,
} from "../lib/finance";
import FinancePortfoliosCard from "./FinancePortfoliosCard";
import FinanceLedgerCard from "./FinanceLedgerCard";
import FinanceEntryForm from "./FinanceEntryForm";
import FinancePortfolioAdmin from "./FinancePortfolioAdmin";
import { isCoreAdmin as checkCoreAdmin } from "../lib/rbac";
import type {
  DbUser,
  EventRecord,
  FinanceCadence,
  FinanceEntryKind,
  FinanceEntryRecord,
  FinanceEntryStatus,
  FinancePermission,
  FinancePortfolioKind,
  FinancePortfolioLinkRecord,
  FinancePortfolioRecord,
  SessionUser,
} from "../lib/types";

interface Props {
  user: SessionUser;
  onBanner: (b: { kind: "ok" | "err"; text: string }) => void;
}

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

  const upcomingBills = openRecurringBills(entries);

  const visibleEntries = filterFinanceEntries(entries, { portfolioId: filterPortfolio, kind: filterKind });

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

      <FinancePortfoliosCard portfolios={portfolios} rollups={rollups} portfolioMap={portfolioMap} />

      <div className="grid-2" style={{ alignItems: "start" }}>
        <FinanceLedgerCard
          portfolios={portfolios}
          visibleEntries={visibleEntries}
          portfolioMap={portfolioMap}
          filterPortfolio={filterPortfolio}
          setFilterPortfolio={setFilterPortfolio}
          filterKind={filterKind}
          setFilterKind={setFilterKind}
          onStatusChange={handleStatusChange}
        />

        {submittablePortfolios.length > 0 && (
          <FinanceEntryForm
            submittablePortfolios={submittablePortfolios}
            events={events}
            entryPortfolioId={entryPortfolioId}
            setEntryPortfolioId={setEntryPortfolioId}
            entryKind={entryKind}
            setEntryKind={setEntryKind}
            entryTitle={entryTitle}
            setEntryTitle={setEntryTitle}
            entryVendor={entryVendor}
            setEntryVendor={setEntryVendor}
            entryCategory={entryCategory}
            setEntryCategory={setEntryCategory}
            entryAmountMajor={entryAmountMajor}
            setEntryAmountMajor={setEntryAmountMajor}
            entryCadence={entryCadence}
            setEntryCadence={setEntryCadence}
            entryDueAt={entryDueAt}
            setEntryDueAt={setEntryDueAt}
            entryEventId={entryEventId}
            setEntryEventId={setEntryEventId}
            entryNotes={entryNotes}
            setEntryNotes={setEntryNotes}
            setEntryReceiptFile={setEntryReceiptFile}
            onSubmit={handleSubmitEntry}
          />
        )}
      </div>

      {canCreatePortfolio && (
        <FinancePortfolioAdmin
          portfolios={portfolios}
          managedPortfolios={managedPortfolios}
          events={events}
          rosterUsers={rosterUsers}
          grants={grants}
          links={links}
          portfolioMap={portfolioMap}
          pfName={pfName}
          setPfName={setPfName}
          pfKind={pfKind}
          setPfKind={setPfKind}
          pfParentId={pfParentId}
          setPfParentId={setPfParentId}
          pfChapter={pfChapter}
          setPfChapter={setPfChapter}
          pfEventId={pfEventId}
          setPfEventId={setPfEventId}
          pfCurrency={pfCurrency}
          setPfCurrency={setPfCurrency}
          pfBudgetMajor={pfBudgetMajor}
          setPfBudgetMajor={setPfBudgetMajor}
          grantPortfolioId={grantPortfolioId}
          setGrantPortfolioId={setGrantPortfolioId}
          grantUserId={grantUserId}
          setGrantUserId={setGrantUserId}
          grantPerm={grantPerm}
          setGrantPerm={setGrantPerm}
          linkSourceId={linkSourceId}
          setLinkSourceId={setLinkSourceId}
          linkTargetId={linkTargetId}
          setLinkTargetId={setLinkTargetId}
          linkType={linkType}
          setLinkType={setLinkType}
          onCreatePortfolio={handleCreatePortfolio}
          onGrantSubmit={handleGrantSubmit}
          onLinkSubmit={handleLinkSubmit}
          onReloadFinance={loadFinance}
        />
      )}
    </div>
  );
}
