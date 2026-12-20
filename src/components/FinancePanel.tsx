import { useCallback, useEffect, useState } from "react";
import {
  computeResponsibleRollups,
  filterFinanceEntries,
  formatMinorCurrency,
  hasPortfolioPermission,
  openRecurringBills,
  type GlobalGrantWithUser,
  type GrantWithUser,
  type PortfolioRollup,
  type PortfolioWithPerm,
} from "../lib/finance";
import FinancePortfoliosCard from "./FinancePortfoliosCard";
import FinancePeopleCard from "./FinancePeopleCard";
import FinanceLedgerCard, { type FinanceEntryPersonPatch } from "./FinanceLedgerCard";
import FinanceEntryForm, { type FinanceAllocationDraft } from "./FinanceEntryForm";
import FinancePortfolioAdmin from "./FinancePortfolioAdmin";
import { isCoreAdmin as checkCoreAdmin } from "../lib/rbac";
import type {
  EventRecord,
  FinanceCadence,
  FinanceEntryAllocationInput,
  FinanceEntryAllocationRecord,
  FinanceEntryKind,
  FinanceEntryRecord,
  FinanceEntryStatus,
  FinancePermission,
  FinancePersonRecord,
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
  const [allocations, setAllocations] = useState<FinanceEntryAllocationRecord[]>([]);
  const [globalGrants, setGlobalGrants] = useState<GlobalGrantWithUser[]>([]);
  const [rollups, setRollups] = useState<Record<string, PortfolioRollup>>({});
  const [events, setEvents] = useState<Array<Pick<EventRecord, "id" | "slug" | "title" | "chapter_code" | "starts_at">>>([]);
  const [people, setPeople] = useState<FinancePersonRecord[]>([]);

  // Filter state
  const [filterPortfolio, setFilterPortfolio] = useState("all");
  const [filterKind, setFilterKind] = useState("all");
  const [filterPerson, setFilterPerson] = useState("all");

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
  const [entryAssignedToId, setEntryAssignedToId] = useState("");
  const [entryExecutorId, setEntryExecutorId] = useState("");
  const [entryBeneficiaryId, setEntryBeneficiaryId] = useState("");
  const [entryBeneficiaryName, setEntryBeneficiaryName] = useState("");
  const [entryAllocations, setEntryAllocations] = useState<FinanceAllocationDraft[]>([]);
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

  // Global finance viewer form (Core Admin only)
  const [globalUserId, setGlobalUserId] = useState("");
  const [globalExpiresAt, setGlobalExpiresAt] = useState("");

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
      allocations: FinanceEntryAllocationRecord[];
      globalGrants: GlobalGrantWithUser[];
      people: FinancePersonRecord[];
      rollups: Record<string, PortfolioRollup>;
      events: Array<Pick<EventRecord, "id" | "slug" | "title" | "chapter_code" | "starts_at">>;
    };
    const pfs = data.portfolios || [];
    setPortfolios(pfs);
    setEntries(data.entries || []);
    setLinks(data.links || []);
    setGrants(data.grants || []);
    setAllocations(data.allocations || []);
    setGlobalGrants(data.globalGrants || []);
    setPeople(data.people || []);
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
  }, [loadFinance]);

  const portfolioMap = new Map(portfolios.map((p) => [p.id, p]));
  const submittablePortfolios = portfolios.filter((p) => hasPortfolioPermission(p.myPermission, "submitter"));
  const managedPortfolios = portfolios.filter((p) => hasPortfolioPermission(p.myPermission, "manager"));
  const canCreatePortfolio = isCoreAdmin || managedPortfolios.length > 0;

  const upcomingBills = openRecurringBills(entries);

  const visibleEntries = filterFinanceEntries(
    entries,
    {
      portfolioId: filterPortfolio,
      kind: filterKind,
      personId: filterPerson,
    },
    allocations,
  );
  const responsibleRows = computeResponsibleRollups(
    filterFinanceEntries(entries, { portfolioId: filterPortfolio, kind: filterKind }, allocations),
    allocations,
  );

  const handleAddAllocation = () => {
    const firstSubmittable = portfolios.find((p) => hasPortfolioPermission(p.myPermission, "submitter"));
    setEntryAllocations((prev) => [
      ...prev,
      { portfolioId: entryPortfolioId || firstSubmittable?.id || "", amountMinor: "" },
    ]);
  };
  const handleRemoveAllocation = (index: number) => {
    setEntryAllocations((prev) => prev.filter((_, i) => i !== index));
  };
  const handleAllocationChange = (index: number, patch: Partial<FinanceAllocationDraft>) => {
    setEntryAllocations((prev) => prev.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  };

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
        assignedToUserId: entryAssignedToId || null,
        executorUserId: entryExecutorId || null,
        beneficiaryUserId: entryBeneficiaryId || null,
        beneficiaryName: entryBeneficiaryName.trim(),
        allocations:
          entryAllocations.length > 0
            ? entryAllocations.map((row) => ({
                portfolioId: row.portfolioId,
                amountMinor: Math.round(Number(row.amountMinor || "0") * 100),
              }))
            : undefined,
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
    setEntryAssignedToId("");
    setEntryExecutorId("");
    setEntryBeneficiaryId("");
    setEntryBeneficiaryName("");
    setEntryAllocations([]);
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

  const handlePersonChange = async (entryId: string, patch: FinanceEntryPersonPatch) => {
    const res = await fetch("/api/finance/entries", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: entryId, ...patch }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      onBanner({ kind: "err", text: data.error || "Failed to update entry people." });
    }
    await loadFinance();
  };

  const handleAllocationsChange = async (
    entryId: string,
    nextAllocations: FinanceEntryAllocationInput[] | null,
  ) => {
    const res = await fetch("/api/finance/entries", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: entryId, allocations: nextAllocations }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      onBanner({ kind: "err", text: data.error || "Failed to update entry split." });
    } else {
      onBanner({ kind: "ok", text: nextAllocations ? "Updated entry split across projects." : "Cleared entry split." });
    }
    await loadFinance();
  };

  const handleGlobalGrantSubmit = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!globalUserId) return;
    const res = await fetch("/api/finance/portfolios", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        action: "upsert_global_grant",
        userId: globalUserId,
        expiresAt: globalExpiresAt ? `${globalExpiresAt}T23:59:59.000Z` : null,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      onBanner({ kind: "err", text: data.error || "Failed to assign global finance viewer." });
      return;
    }
    onBanner({ kind: "ok", text: "Granted read-only global finance visibility." });
    setGlobalUserId("");
    setGlobalExpiresAt("");
    await loadFinance();
  };

  const handleRemoveGlobalGrant = async (userId: string) => {
    const res = await fetch("/api/finance/portfolios", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "remove_global_grant", userId }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      onBanner({ kind: "err", text: data.error || "Failed to revoke global finance viewer." });
    }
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

      <FinancePeopleCard rows={responsibleRows} people={people} portfolioMap={portfolioMap} />

      {/* The ledger takes the full width unless there is an entry form beside it. */}
      <div className={submittablePortfolios.length > 0 ? "grid-2 grid-2--list" : undefined} style={{ alignItems: "start" }}>
        <FinanceLedgerCard
          portfolios={portfolios}
          visibleEntries={visibleEntries}
          portfolioMap={portfolioMap}
          allocations={allocations}
          people={people}
          filterPortfolio={filterPortfolio}
          setFilterPortfolio={setFilterPortfolio}
          filterKind={filterKind}
          setFilterKind={setFilterKind}
          filterPerson={filterPerson}
          setFilterPerson={setFilterPerson}
          onStatusChange={handleStatusChange}
          onPersonChange={handlePersonChange}
          onAllocationsChange={handleAllocationsChange}
        />

        {submittablePortfolios.length > 0 && (
          <FinanceEntryForm
            submittablePortfolios={submittablePortfolios}
            people={people}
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
            entryAssignedToId={entryAssignedToId}
            setEntryAssignedToId={setEntryAssignedToId}
            entryExecutorId={entryExecutorId}
            setEntryExecutorId={setEntryExecutorId}
            entryBeneficiaryId={entryBeneficiaryId}
            setEntryBeneficiaryId={setEntryBeneficiaryId}
            entryBeneficiaryName={entryBeneficiaryName}
            setEntryBeneficiaryName={setEntryBeneficiaryName}
            entryAllocations={entryAllocations}
            onAddAllocation={handleAddAllocation}
            onRemoveAllocation={handleRemoveAllocation}
            onAllocationChange={handleAllocationChange}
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
          rosterUsers={people}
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
          isCoreAdmin={isCoreAdmin}
          globalGrants={globalGrants}
          globalUserId={globalUserId}
          setGlobalUserId={setGlobalUserId}
          globalExpiresAt={globalExpiresAt}
          setGlobalExpiresAt={setGlobalExpiresAt}
          onGlobalGrantSubmit={handleGlobalGrantSubmit}
          onRemoveGlobalGrant={handleRemoveGlobalGrant}
        />
      )}
    </div>
  );
}
