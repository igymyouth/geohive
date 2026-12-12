import { useState } from "react";
import { parseJsonArraySafe, type CmsFact, type OutreachImage, type OutreachImageLayout, type OutreachStep } from "../lib/cms";
import { isCoreAdmin as checkCoreAdmin } from "../lib/rbac";
import type { ChapterRecord, OutreachItemRecord, PastEventRecord, SessionUser } from "../lib/types";
import ShortlinkQrButton from "./ShortlinkQrButton";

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

  const [editingCmsId, setEditingCmsId] = useState<string | null>(null);
  const [cmsKind, setCmsKind] = useState<"outreach" | "past_event">("outreach");
  const [cmsChapterCode, setCmsChapterCode] = useState(isCoreAdmin ? "" : user.chapterCode || "");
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

  const resetForm = () => {
    setEditingCmsId(null);
    setCmsChapterCode(isCoreAdmin ? "" : user.chapterCode || "");
    setCmsSlug("");
    setCmsTitle("");
    setCmsDateLabel("");
    setCmsSummary("");
    setCmsEventUrl("");
    setCmsSortOrder("0");
    setCmsPublished(true);
    setCmsKicker("");
    setCmsBylineText("");
    setCmsBylineName("");
    setCmsLede("");
    setCmsBodyMd("");
    setCmsSteps([]);
    setCmsFacts([]);
    setCmsAcksText("");
    setCmsAfterword("");
    setCmsClosing("");
    setCmsImages([]);
    setCmsSubtitle("");
    setCmsDatesLabel("");
    setCmsVenue("");
    setCmsLocation("");
    setCmsSectionsJson("[]");
    setCmsAimsText("");
    setCmsVision("");
  };

  const selectOutreach = (o: OutreachItemRecord) => {
    setEditingCmsId(o.id);
    setCmsKind("outreach");
    setCmsChapterCode(o.chapter_code || "");
    setCmsSlug(o.slug || "");
    setCmsTitle(o.title);
    setCmsDateLabel(o.date_label);
    setCmsSummary(o.summary);
    setCmsEventUrl(o.event_url);
    setCmsSortOrder(String(o.sort_order ?? 0));
    setCmsPublished(o.published === 1);
    setCmsKicker(o.kicker || "");
    setCmsBylineText(o.byline_text || "");
    setCmsBylineName(o.byline_name || "");
    setCmsLede(o.lede || "");
    setCmsBodyMd(o.body_md || "");
    setCmsSteps(parseJsonArraySafe<OutreachStep>(o.steps_json));
    setCmsFacts(parseJsonArraySafe<CmsFact>(o.facts_json));
    setCmsAcksText(parseJsonArraySafe<string>(o.acknowledgements_json).join("\n"));
    setCmsAfterword(o.afterword || "");
    setCmsClosing(o.closing || "");
    setCmsImages(parseJsonArraySafe<OutreachImage>(o.images_json));
  };

  const selectPastEvent = (p: PastEventRecord) => {
    setEditingCmsId(p.id);
    setCmsKind("past_event");
    setCmsSlug(p.slug);
    setCmsTitle(p.title);
    setCmsDateLabel(p.year_label);
    setCmsSummary(p.summary);
    setCmsBodyMd(p.body_md || "");
    setCmsSortOrder(String(p.sort_order ?? 0));
    setCmsPublished(p.published === 1);
    setCmsSubtitle(p.subtitle || "");
    setCmsDatesLabel(p.dates_label || "");
    setCmsVenue(p.venue || "");
    setCmsLocation(p.location || "");
    setCmsFacts(parseJsonArraySafe<CmsFact>(p.facts_json));
    setCmsSectionsJson(p.sections_json || "[]");
    setCmsAimsText(parseJsonArraySafe<string>(p.aims_json).join("\n"));
    setCmsVision(p.vision || "");
  };

  const handleSaveCms = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    const linesFrom = (txt: string) =>
      txt
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);

    const payload =
      cmsKind === "outreach"
        ? {
            ...(editingCmsId ? { id: editingCmsId } : {}),
            kind: "outreach",
            chapterCode: isCoreAdmin ? cmsChapterCode || null : user.chapterCode,
            slug: cmsSlug || null,
            title: cmsTitle,
            dateLabel: cmsDateLabel,
            summary: cmsSummary,
            eventUrl: cmsEventUrl,
            sortOrder: Number(cmsSortOrder) || 0,
            published: cmsPublished,
            kicker: cmsKicker,
            bylineText: cmsBylineText,
            bylineName: cmsBylineName,
            lede: cmsLede,
            bodyMd: cmsBodyMd,
            steps: cmsSteps,
            facts: cmsFacts,
            acknowledgements: linesFrom(cmsAcksText),
            afterword: cmsAfterword,
            closing: cmsClosing,
            images: cmsImages,
          }
        : {
            ...(editingCmsId ? { id: editingCmsId } : {}),
            kind: "past_event",
            slug: cmsSlug || undefined,
            title: cmsTitle,
            subtitle: cmsSubtitle,
            yearLabel: cmsDateLabel,
            datesLabel: cmsDatesLabel,
            venue: cmsVenue,
            location: cmsLocation,
            summary: cmsSummary,
            bodyMd: cmsBodyMd,
            facts: cmsFacts,
            sectionsJson: cmsSectionsJson,
            aims: linesFrom(cmsAimsText),
            vision: cmsVision,
            sortOrder: Number(cmsSortOrder) || 0,
            published: cmsPublished,
          };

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
      <div className="card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", marginBottom: "0.6rem" }}>
          <h3 style={{ margin: 0 }}>
            CMS: Outreach ({outreach.length}) &amp; Past Events ({pastEvents.length})
          </h3>
          <button type="button" className="btn btn-ghost btn-sm" onClick={resetForm}>
            + New Entry
          </button>
        </div>
        <p style={{ fontSize: "0.84rem" }}>
          Edge-cached feed at <code>/api/public/chapters</code>. Use B2 public image URLs (<code>/api/media/public/...</code>) for outreach galleries.
        </p>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Kind</th>
                <th>Title</th>
                <th>Scope / Actions</th>
              </tr>
            </thead>
            <tbody>
              {outreach.map((o) => {
                const imgs = parseJsonArraySafe<OutreachImage>(o.images_json);
                return (
                  <tr key={o.id}>
                    <td>
                      <span className="tag">outreach</span>
                      {o.published !== 1 && <div className="tag tag--warn" style={{ marginTop: "0.25rem" }}>draft</div>}
                    </td>
                    <td>
                      <strong>{o.title}</strong>
                      <div style={{ fontSize: "0.82rem" }}>{o.lede || o.summary}</div>
                      {imgs.length > 0 && (
                        <div className="mono" style={{ fontSize: "0.72rem", color: "var(--ink-soft)" }}>
                          {imgs.length} photo(s)
                        </div>
                      )}
                    </td>
                    <td className="mono">
                      <div>{o.chapter_code?.toUpperCase() || "GLOBAL"}</div>
                      <div style={{ display: "flex", gap: "0.35rem", marginTop: "0.3rem", flexWrap: "wrap" }}>
                        {(isCoreAdmin ||
                          (user.chapterCode &&
                            o.chapter_code?.toLowerCase() === user.chapterCode.toLowerCase())) && (
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => selectOutreach(o)}>
                            Edit
                          </button>
                        )}
                        {isCoreAdmin && (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => handleDeleteCms("outreach", o.id, o.title)}
                          >
                            Delete
                          </button>
                        )}
                        <ShortlinkQrButton
                          title={o.title}
                          url={`https://i-gymyouth.org/events/outreach#${encodeURIComponent(o.slug || o.id)}`}
                          chapterCode={o.chapter_code}
                          onBanner={onBanner}
                        />
                      </div>
                    </td>
                  </tr>
                );
              })}
              {pastEvents.map((p) => (
                <tr key={p.id}>
                  <td>
                    <span className="tag tag--ok">past</span>
                    {p.published !== 1 && <div className="tag tag--warn" style={{ marginTop: "0.25rem" }}>draft</div>}
                  </td>
                  <td>
                    <strong>{p.title}</strong>
                    <div style={{ fontSize: "0.82rem" }}>{p.subtitle || p.summary}</div>
                    <div className="mono" style={{ fontSize: "0.72rem", color: "var(--ink-soft)" }}>
                      /{p.slug}
                    </div>
                  </td>
                  <td className="mono">
                    <div>{p.dates_label || p.year_label || "-"}</div>
                    {isCoreAdmin && (
                      <div style={{ display: "flex", gap: "0.35rem", marginTop: "0.3rem", flexWrap: "wrap" }}>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => selectPastEvent(p)}>
                          Edit
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => handleDeleteCms("past_event", p.id, p.title)}
                        >
                          Delete
                        </button>
                      </div>
                    )}
                    <div style={{ marginTop: "0.3rem" }}>
                      <ShortlinkQrButton
                        title={p.title}
                        url={`https://i-gymyouth.org/events/past/${encodeURIComponent(p.slug)}`}
                        onBanner={onBanner}
                      />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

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
              <label htmlFor="cms-chapter">Chapter (ISO-2)</label>
              <select
                id="cms-chapter"
                disabled={!isCoreAdmin}
                value={cmsChapterCode}
                onChange={(e) => setCmsChapterCode(e.target.value)}
              >
                {isCoreAdmin && <option value="">GLOBAL (All Chapters)</option>}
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
          <details style={{ marginBottom: "0.9rem" }} open={Boolean(cmsLede || cmsBodyMd || cmsImages.length > 0)}>
            <summary style={{ cursor: "pointer", fontWeight: 600, marginBottom: "0.75rem" }}>
              Rich Outreach Story, Facts &amp; B2 Gallery ({cmsImages.length} photos)
            </summary>

            <div className="grid-2">
              <div className="field">
                <label htmlFor="out-kicker">Kicker</label>
                <input
                  id="out-kicker"
                  value={cmsKicker}
                  onChange={(e) => setCmsKicker(e.target.value)}
                  placeholder="India · Jalgaon district, Maharashtra"
                />
              </div>
              <div className="field">
                <label htmlFor="out-url">External / Event URL</label>
                <input
                  id="out-url"
                  value={cmsEventUrl}
                  onChange={(e) => setCmsEventUrl(e.target.value)}
                  placeholder="https://... or /events/..."
                />
              </div>
            </div>

            <div className="grid-3">
              <div className="field">
                <label htmlFor="out-btxt">Byline Prefix</label>
                <input
                  id="out-btxt"
                  value={cmsBylineText}
                  onChange={(e) => setCmsBylineText(e.target.value)}
                  placeholder="An I-GYM outreach initiative by Youth Leader"
                />
              </div>
              <div className="field">
                <label htmlFor="out-bname">Byline Name / Partner</label>
                <input
                  id="out-bname"
                  value={cmsBylineName}
                  onChange={(e) => setCmsBylineName(e.target.value)}
                  placeholder="Apurva Patil"
                />
              </div>
              <div className="field">
                <label htmlFor="out-sort">Sort Order</label>
                <input
                  id="out-sort"
                  type="number"
                  value={cmsSortOrder}
                  onChange={(e) => setCmsSortOrder(e.target.value)}
                />
              </div>
            </div>

            <div className="field">
              <label htmlFor="out-lede">Lede Paragraph</label>
              <textarea id="out-lede" value={cmsLede} onChange={(e) => setCmsLede(e.target.value)} />
            </div>

            <div className="field">
              <label htmlFor="out-body">Full Story Body (Markdown / blank-line paragraphs)</label>
              <textarea id="out-body" value={cmsBodyMd} onChange={(e) => setCmsBodyMd(e.target.value)} />
            </div>

            <div style={{ marginBottom: "0.85rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.35rem" }}>
                <strong style={{ fontSize: "0.85rem" }}>Key Facts ({cmsFacts.length})</strong>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setCmsFacts((prev) => [...prev, { label: "", value: "" }])}
                >
                  + Add Fact
                </button>
              </div>
              {cmsFacts.map((f, idx) => (
                <div key={idx} className="cms-kv-row">
                  <input
                    placeholder="Label (e.g. Venue)"
                    value={f.label}
                    onChange={(e) =>
                      setCmsFacts((prev) => prev.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)))
                    }
                  />
                  <input
                    placeholder="Value"
                    value={f.value}
                    onChange={(e) =>
                      setCmsFacts((prev) => prev.map((x, i) => (i === idx ? { ...x, value: e.target.value } : x)))
                    }
                  />
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setCmsFacts((prev) => prev.filter((_, i) => i !== idx))}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>

            <div style={{ marginBottom: "0.85rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.35rem" }}>
                <strong style={{ fontSize: "0.85rem" }}>Learning Approach Steps ({cmsSteps.length})</strong>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setCmsSteps((prev) => [...prev, { title: "", text: "" }])}
                >
                  + Add Step
                </button>
              </div>
              {cmsSteps.map((st, idx) => (
                <div key={idx} className="cms-kv-row">
                  <input
                    placeholder="Step Title (e.g. Observe)"
                    value={st.title}
                    onChange={(e) =>
                      setCmsSteps((prev) => prev.map((x, i) => (i === idx ? { ...x, title: e.target.value } : x)))
                    }
                  />
                  <input
                    placeholder="Description"
                    value={st.text}
                    onChange={(e) =>
                      setCmsSteps((prev) => prev.map((x, i) => (i === idx ? { ...x, text: e.target.value } : x)))
                    }
                  />
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setCmsSteps((prev) => prev.filter((_, i) => i !== idx))}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>

            <div style={{ marginBottom: "0.85rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.35rem" }}>
                <strong style={{ fontSize: "0.85rem" }}>Gallery Images — B2 Public URLs ({cmsImages.length})</strong>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() =>
                    setCmsImages((prev) => [...prev, { url: "", layout: prev.length === 0 ? "lead" : "wide", alt: "", caption: "" }])
                  }
                >
                  + Add Photo
                </button>
              </div>
              {cmsImages.map((img, idx) => (
                <div key={idx} className="card" style={{ padding: "0.6rem", marginBottom: "0.45rem", background: "var(--stone)" }}>
                  <div className="cms-kv-row cms-kv-row--media">
                    <input
                      placeholder="/api/media/public/..."
                      value={img.url}
                      onChange={(e) =>
                        setCmsImages((prev) => prev.map((x, i) => (i === idx ? { ...x, url: e.target.value } : x)))
                      }
                    />
                    <select
                      value={img.layout}
                      onChange={(e) =>
                        setCmsImages((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, layout: e.target.value as OutreachImageLayout } : x)),
                        )
                      }
                    >
                      <option value="lead">lead</option>
                      <option value="tall">tall</option>
                      <option value="wide">wide</option>
                      <option value="more">more</option>
                    </select>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setCmsImages((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      ×
                    </button>
                  </div>
                  <div className="grid-2">
                    <input
                      placeholder="Alt text (accessibility)"
                      value={img.alt}
                      onChange={(e) =>
                        setCmsImages((prev) => prev.map((x, i) => (i === idx ? { ...x, alt: e.target.value } : x)))
                      }
                    />
                    <input
                      placeholder="Caption (optional)"
                      value={img.caption}
                      onChange={(e) =>
                        setCmsImages((prev) => prev.map((x, i) => (i === idx ? { ...x, caption: e.target.value } : x)))
                      }
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="field">
              <label htmlFor="out-acks">Acknowledgements (one paragraph per line)</label>
              <textarea id="out-acks" value={cmsAcksText} onChange={(e) => setCmsAcksText(e.target.value)} />
            </div>

            <div className="grid-2">
              <div className="field">
                <label htmlFor="out-after">Afterword (Dark Band)</label>
                <textarea id="out-after" value={cmsAfterword} onChange={(e) => setCmsAfterword(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="out-closing">Closing Quote</label>
                <textarea id="out-closing" value={cmsClosing} onChange={(e) => setCmsClosing(e.target.value)} />
              </div>
            </div>
          </details>
        ) : (
          <details style={{ marginBottom: "0.9rem" }} open={Boolean(cmsSubtitle || cmsBodyMd || cmsVenue || cmsFacts.length > 0)}>
            <summary style={{ cursor: "pointer", fontWeight: 600, marginBottom: "0.75rem" }}>
              Rich Past Event Write-up, Facts &amp; Sections
            </summary>

            <div className="field">
              <label htmlFor="pst-sub">Subtitle</label>
              <input
                id="pst-sub"
                value={cmsSubtitle}
                onChange={(e) => setCmsSubtitle(e.target.value)}
                placeholder="Advancing Scientific Understanding Through Progressive Learning"
              />
            </div>

            <div className="grid-3">
              <div className="field">
                <label htmlFor="pst-dates">Exact Dates</label>
                <input
                  id="pst-dates"
                  value={cmsDatesLabel}
                  onChange={(e) => setCmsDatesLabel(e.target.value)}
                  placeholder="24–28 July 2026"
                />
              </div>
              <div className="field">
                <label htmlFor="pst-venue">Venue</label>
                <input
                  id="pst-venue"
                  value={cmsVenue}
                  onChange={(e) => setCmsVenue(e.target.value)}
                  placeholder="Prayoga Institute of Education Research"
                />
              </div>
              <div className="field">
                <label htmlFor="pst-loc">Location</label>
                <input
                  id="pst-loc"
                  value={cmsLocation}
                  onChange={(e) => setCmsLocation(e.target.value)}
                  placeholder="Bangalore, India"
                />
              </div>
            </div>

            <div style={{ marginBottom: "0.85rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.35rem" }}>
                <strong style={{ fontSize: "0.85rem" }}>Key Facts ({cmsFacts.length})</strong>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setCmsFacts((prev) => [...prev, { label: "", value: "" }])}
                >
                  + Add Fact
                </button>
              </div>
              {cmsFacts.map((f, idx) => (
                <div key={idx} className="cms-kv-row">
                  <input
                    placeholder="Label"
                    value={f.label}
                    onChange={(e) =>
                      setCmsFacts((prev) => prev.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)))
                    }
                  />
                  <input
                    placeholder="Value"
                    value={f.value}
                    onChange={(e) =>
                      setCmsFacts((prev) => prev.map((x, i) => (i === idx ? { ...x, value: e.target.value } : x)))
                    }
                  />
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setCmsFacts((prev) => prev.filter((_, i) => i !== idx))}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>

            <div className="field">
              <label htmlFor="pst-body">Overview / Write-up Body (Markdown)</label>
              <textarea id="pst-body" value={cmsBodyMd} onChange={(e) => setCmsBodyMd(e.target.value)} />
            </div>

            <div className="field">
              <label htmlFor="pst-aims">Aims (one per line)</label>
              <textarea id="pst-aims" value={cmsAimsText} onChange={(e) => setCmsAimsText(e.target.value)} />
            </div>

            <div className="field">
              <label htmlFor="pst-vision">Vision Statement</label>
              <textarea id="pst-vision" value={cmsVision} onChange={(e) => setCmsVision(e.target.value)} />
            </div>

            <div className="field">
              <label htmlFor="pst-sec">Structured Sections (JSON array — tracks, days, pullquotes)</label>
              <textarea
                id="pst-sec"
                className="mono"
                style={{ fontSize: "0.78rem" }}
                value={cmsSectionsJson}
                onChange={(e) => setCmsSectionsJson(e.target.value)}
              />
            </div>
          </details>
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
