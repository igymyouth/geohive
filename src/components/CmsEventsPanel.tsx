import { useState } from "react";
import { type CmsFact, type OutreachImage, type OutreachStep } from "../lib/cms";
import {
  buildCmsSavePayload,
  emptyCmsFormValues,
  outreachFormValues,
  pastEventFormValues,
  type CmsFormValues,
} from "../lib/cms-events";
import { hasAllChapterScope, isCoreAdmin as checkCoreAdmin } from "../lib/rbac";
import type { ChapterRecord, OutreachItemRecord, PastEventRecord, SessionUser } from "../lib/types";
import CmsEventListCard from "./CmsEventListCard";
import CmsOutreachFields from "./CmsOutreachFields";
import CmsPastEventFields from "./CmsPastEventFields";

interface Props {
  user: SessionUser;
  chapters: Array<ChapterRecord & { member_count: number }>;
  outreach: OutreachItemRecord[];
  pastEvents: PastEventRecord[];
  onReloadCms: () => Promise<void>;
  onBanner: (b: { kind: "ok" | "err"; text: string }) => void;
}

export default function CmsEventsPanel({
  user,
  chapters,
  outreach,
  pastEvents,
  onReloadCms,
  onBanner,
}: Props) {
  const isCoreAdmin = checkCoreAdmin(user);
  // Core Admins and the I-GYM-wide coordinator may file stories under any chapter.
  const allChapters = hasAllChapterScope(user);

  const [editingCmsId, setEditingCmsId] = useState<string | null>(null);
  const [cmsKind, setCmsKind] = useState<"outreach" | "past_event">("outreach");
  const [cmsChapterCode, setCmsChapterCode] = useState(allChapters ? "" : user.chapterCode || "");
  const [cmsSlug, setCmsSlug] = useState("");
  const [cmsTitle, setCmsTitle] = useState("");
  const [cmsDateLabel, setCmsDateLabel] = useState("");
  const [cmsSummary, setCmsSummary] = useState("");
  const [cmsEventUrl, setCmsEventUrl] = useState("");
  const [cmsSortOrder, setCmsSortOrder] = useState("0");
  const [cmsPublished, setCmsPublished] = useState(true);

  // Outreach rich fields
  const [cmsKicker, setCmsKicker] = useState("");
  const [cmsBylineText, setCmsBylineText] = useState("");
  const [cmsBylineName, setCmsBylineName] = useState("");
  const [cmsLede, setCmsLede] = useState("");
  const [cmsBodyMd, setCmsBodyMd] = useState("");
  const [cmsSteps, setCmsSteps] = useState<OutreachStep[]>([]);
  const [cmsFacts, setCmsFacts] = useState<CmsFact[]>([]);
  const [cmsAcksText, setCmsAcksText] = useState("");
  const [cmsAfterword, setCmsAfterword] = useState("");
  const [cmsClosing, setCmsClosing] = useState("");
  const [cmsImages, setCmsImages] = useState<OutreachImage[]>([]);

  // Past Event rich fields
  const [cmsSubtitle, setCmsSubtitle] = useState("");
  const [cmsDatesLabel, setCmsDatesLabel] = useState("");
  const [cmsVenue, setCmsVenue] = useState("");
  const [cmsLocation, setCmsLocation] = useState("");
  const [cmsSectionsJson, setCmsSectionsJson] = useState("[]");
  const [cmsAimsText, setCmsAimsText] = useState("");
  const [cmsVision, setCmsVision] = useState("");

  const applyCmsFormValues = (v: CmsFormValues) => {
    setCmsKind(v.kind);
    setCmsChapterCode(v.chapterCode);
    setCmsSlug(v.slug);
    setCmsTitle(v.title);
    setCmsDateLabel(v.dateLabel);
    setCmsSummary(v.summary);
    setCmsEventUrl(v.eventUrl);
    setCmsSortOrder(v.sortOrder);
    setCmsPublished(v.published);
    setCmsKicker(v.kicker);
    setCmsBylineText(v.bylineText);
    setCmsBylineName(v.bylineName);
    setCmsLede(v.lede);
    setCmsBodyMd(v.bodyMd);
    setCmsSteps(v.steps);
    setCmsFacts(v.facts);
    setCmsAcksText(v.acksText);
    setCmsAfterword(v.afterword);
    setCmsClosing(v.closing);
    setCmsImages(v.images);
    setCmsSubtitle(v.subtitle);
    setCmsDatesLabel(v.datesLabel);
    setCmsVenue(v.venue);
    setCmsLocation(v.location);
    setCmsSectionsJson(v.sectionsJson);
    setCmsAimsText(v.aimsText);
    setCmsVision(v.vision);
  };

  const resetForm = () => {
    setEditingCmsId(null);
    // The entry kind intentionally survives a reset (matches prior behavior).
    applyCmsFormValues({
      ...emptyCmsFormValues(allChapters ? "" : user.chapterCode || ""),
      kind: cmsKind,
    });
  };

  const selectOutreach = (o: OutreachItemRecord) => {
    setEditingCmsId(o.id);
    applyCmsFormValues(outreachFormValues(o));
  };

  const selectPastEvent = (p: PastEventRecord) => {
    setEditingCmsId(p.id);
    applyCmsFormValues(pastEventFormValues(p));
  };

  const handleSaveCms = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    const payload = buildCmsSavePayload(
      {
        kind: cmsKind,
        chapterCode: cmsChapterCode,
        slug: cmsSlug,
        title: cmsTitle,
        dateLabel: cmsDateLabel,
        summary: cmsSummary,
        eventUrl: cmsEventUrl,
        sortOrder: cmsSortOrder,
        published: cmsPublished,
        kicker: cmsKicker,
        bylineText: cmsBylineText,
        bylineName: cmsBylineName,
        lede: cmsLede,
        bodyMd: cmsBodyMd,
        steps: cmsSteps,
        facts: cmsFacts,
        acksText: cmsAcksText,
        afterword: cmsAfterword,
        closing: cmsClosing,
        images: cmsImages,
        subtitle: cmsSubtitle,
        datesLabel: cmsDatesLabel,
        venue: cmsVenue,
        location: cmsLocation,
        sectionsJson: cmsSectionsJson,
        aimsText: cmsAimsText,
        vision: cmsVision,
      },
      { editingId: editingCmsId, isCoreAdmin: allChapters, userChapterCode: user.chapterCode },
    );

    const res = await fetch("/api/cms/content", {
      method: editingCmsId ? "PATCH" : "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      onBanner({ kind: "err", text: data.error || "Failed to save CMS item." });
      return;
    }
    resetForm();
    onBanner({ kind: "ok", text: "Saved CMS entry." });
    await onReloadCms();
  };

  const handleDeleteCms = async (kind: "outreach" | "past_event", id: string, title: string) => {
    const res = await fetch(`/api/cms/content?kind=${kind}&id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      onBanner({ kind: "err", text: data.error || "Failed to delete CMS entry." });
      return;
    }
    if (editingCmsId === id) resetForm();
    onBanner({ kind: "ok", text: `Deleted "${title}".` });
    await onReloadCms();
  };

  return (
    <div className="grid-2" style={{ alignItems: "start" }}>
      <CmsEventListCard
        user={user}
        isCoreAdmin={isCoreAdmin}
        outreach={outreach}
        pastEvents={pastEvents}
        onNewEntry={resetForm}
        onSelectOutreach={selectOutreach}
        onSelectPastEvent={selectPastEvent}
        onDelete={handleDeleteCms}
        onBanner={onBanner}
      />

      <form onSubmit={handleSaveCms} className="card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
          <h3 style={{ marginTop: 0 }}>{editingCmsId ? "Edit CMS Entry" : "Add CMS Entry"}</h3>
          {editingCmsId && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={resetForm}>
              Cancel
            </button>
          )}
        </div>

        <div className="grid-2">
          <div className="field">
            <label htmlFor="cms-kind">Type</label>
            <select
              id="cms-kind"
              disabled={Boolean(editingCmsId)}
              value={cmsKind}
              onChange={(e) => setCmsKind(e.target.value as "outreach" | "past_event")}
            >
              <option value="outreach">Outreach Initiative</option>
              {isCoreAdmin && <option value="past_event">Past Event Archive</option>}
            </select>
          </div>
          <div className="field">
            <label htmlFor="cms-date">Date / Year Label</label>
            <input
              id="cms-date"
              value={cmsDateLabel}
              onChange={(e) => setCmsDateLabel(e.target.value)}
              placeholder={cmsKind === "past_event" ? "July 2026" : "May 2026"}
            />
          </div>
        </div>

        <div className="grid-2">
          <div className="field">
            <label htmlFor="cms-slug">Slug {cmsKind === "past_event" ? "(auto if blank)" : "(optional anchor/slug)"}</label>
            <input
              id="cms-slug"
              value={cmsSlug}
              onChange={(e) => setCmsSlug(e.target.value)}
              placeholder={cmsKind === "past_event" ? "igym-2026" : "chitradurga-workshop-2026"}
            />
          </div>
          {cmsKind === "outreach" ? (
            <div className="field">
              <label htmlFor="cms-chapter">Chapter</label>
              <select
                id="cms-chapter"
                disabled={!allChapters}
                value={cmsChapterCode}
                onChange={(e) => setCmsChapterCode(e.target.value)}
              >
                {allChapters && <option value="">All chapters (global)</option>}
                {chapters.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name} ({c.code.toUpperCase()})
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="field">
              <label htmlFor="cms-sort">Sort Order</label>
              <input
                id="cms-sort"
                type="number"
                value={cmsSortOrder}
                onChange={(e) => setCmsSortOrder(e.target.value)}
              />
            </div>
          )}
        </div>

        <div className="field">
          <label htmlFor="cms-title">Title *</label>
          <input id="cms-title" required value={cmsTitle} onChange={(e) => setCmsTitle(e.target.value)} />
        </div>

        <div className="field">
          <label htmlFor="cms-sum">Short Summary</label>
          <textarea id="cms-sum" value={cmsSummary} onChange={(e) => setCmsSummary(e.target.value)} />
        </div>

        {cmsKind === "outreach" ? (
          <CmsOutreachFields
            cmsKicker={cmsKicker}
            setCmsKicker={setCmsKicker}
            cmsEventUrl={cmsEventUrl}
            setCmsEventUrl={setCmsEventUrl}
            cmsBylineText={cmsBylineText}
            setCmsBylineText={setCmsBylineText}
            cmsBylineName={cmsBylineName}
            setCmsBylineName={setCmsBylineName}
            cmsSortOrder={cmsSortOrder}
            setCmsSortOrder={setCmsSortOrder}
            cmsLede={cmsLede}
            setCmsLede={setCmsLede}
            cmsBodyMd={cmsBodyMd}
            setCmsBodyMd={setCmsBodyMd}
            cmsSteps={cmsSteps}
            setCmsSteps={setCmsSteps}
            cmsFacts={cmsFacts}
            setCmsFacts={setCmsFacts}
            cmsImages={cmsImages}
            setCmsImages={setCmsImages}
            cmsAcksText={cmsAcksText}
            setCmsAcksText={setCmsAcksText}
            cmsAfterword={cmsAfterword}
            setCmsAfterword={setCmsAfterword}
            cmsClosing={cmsClosing}
            setCmsClosing={setCmsClosing}
          />
        ) : (
          <CmsPastEventFields
            cmsSubtitle={cmsSubtitle}
            setCmsSubtitle={setCmsSubtitle}
            cmsDatesLabel={cmsDatesLabel}
            setCmsDatesLabel={setCmsDatesLabel}
            cmsVenue={cmsVenue}
            setCmsVenue={setCmsVenue}
            cmsLocation={cmsLocation}
            setCmsLocation={setCmsLocation}
            cmsFacts={cmsFacts}
            setCmsFacts={setCmsFacts}
            cmsBodyMd={cmsBodyMd}
            setCmsBodyMd={setCmsBodyMd}
            cmsAimsText={cmsAimsText}
            setCmsAimsText={setCmsAimsText}
            cmsVision={cmsVision}
            setCmsVision={setCmsVision}
            cmsSectionsJson={cmsSectionsJson}
            setCmsSectionsJson={setCmsSectionsJson}
          />
        )}

        <label style={{ display: "flex", alignItems: "center", gap: "0.45rem", marginBottom: "0.85rem" }}>
          <input type="checkbox" checked={cmsPublished} onChange={(e) => setCmsPublished(e.target.checked)} />
          Published to <code>/api/public/chapters</code>
        </label>

        <button type="submit" className="btn btn-primary btn-sm">
          {editingCmsId ? "Save Changes" : "Save CMS Entry"}
        </button>
      </form>
    </div>
  );
}
