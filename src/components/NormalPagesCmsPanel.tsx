import { useCallback, useEffect, useState } from "react";
import type { CmsPageRecord } from "../lib/types";

interface Props {
  onBanner: (b: { kind: "ok" | "err"; text: string }) => void;
}

export default function NormalPagesCmsPanel({ onBanner }: Props) {
  const [pages, setPages] = useState<CmsPageRecord[]>([]);
  const [slug, setSlug] = useState("");
  const [title, setTitle] = useState("");
  const [eyebrow, setEyebrow] = useState("");
  const [summary, setSummary] = useState("");
  const [bodyMd, setBodyMd] = useState("");
  const [heroImageUrl, setHeroImageUrl] = useState("");
  const [seoTitle, setSeoTitle] = useState("");
  const [seoDescription, setSeoDescription] = useState("");
  const [sectionsJson, setSectionsJson] = useState("[]");
  const [published, setPublished] = useState(true);
  const [expectedVersion, setExpectedVersion] = useState<number | undefined>(undefined);

  const loadPages = useCallback(async () => {
    const res = await fetch("/api/cms/pages");
    if (res.ok) {
      const data = (await res.json()) as { pages: CmsPageRecord[] };
      setPages(data.pages || []);
    }
  }, []);

  useEffect(() => {
    loadPages();
  }, [loadPages]);

  const selectForEdit = (p: CmsPageRecord) => {
    setSlug(p.slug);
    setTitle(p.title);
    setEyebrow(p.eyebrow);
    setSummary(p.summary);
    setBodyMd(p.body_md);
    setHeroImageUrl(p.hero_image_url);
    setSeoTitle(p.seo_title);
    setSeoDescription(p.seo_description);
    setSectionsJson(p.sections_json || "[]");
    setPublished(p.published === 1);
    setExpectedVersion(p.version);
  };

  const resetForm = () => {
    setSlug("");
    setTitle("");
    setEyebrow("");
    setSummary("");
    setBodyMd("");
    setHeroImageUrl("");
    setSeoTitle("");
    setSeoDescription("");
    setSectionsJson("[]");
    setPublished(true);
    setExpectedVersion(undefined);
  };

  const handleSave = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    const res = await fetch("/api/cms/pages", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        slug,
        title,
        eyebrow,
        summary,
        bodyMd,
        heroImageUrl,
        seoTitle,
        seoDescription,
        sectionsJson,
        published,
        expectedVersion,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string; page?: CmsPageRecord };
    if (!res.ok || !data.page) {
      onBanner({ kind: "err", text: data.error || "Failed to save normal page." });
      return;
    }
    onBanner({ kind: "ok", text: `Saved page "${data.page.slug}" (v${data.page.version}).` });
    selectForEdit(data.page);
    await loadPages();
  };

  const handleDelete = async (targetSlug: string) => {
    const res = await fetch(`/api/cms/pages?slug=${encodeURIComponent(targetSlug)}`, { method: "DELETE" });
    if (res.ok) {
      if (slug === targetSlug) resetForm();
      onBanner({ kind: "ok", text: `Deleted page "${targetSlug}".` });
      await loadPages();
    }
  };

  const handlePreview = async (pageSlug: string) => {
    const res = await fetch("/api/cms/preview-token", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ slug: pageSlug }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string; previewPath?: string };
    if (!res.ok || !data.previewPath) {
      onBanner({ kind: "err", text: data.error || "Failed to mint preview link." });
      return;
    }
    window.open(`https://i-gymyouth.org${data.previewPath}`, "_blank", "noopener");
  };

  const appendSectionTemplate = () => {
    try {
      const current = JSON.parse(sectionsJson || "[]");
      const arr = Array.isArray(current) ? current : [];
      arr.push({
        id: `sec_${arr.length + 1}`,
        eyebrow: "Section",
        heading: "New Section Heading",
        body: "",
        imageUrl: "",
      });
      setSectionsJson(JSON.stringify(arr, null, 2));
    } catch {
      onBanner({ kind: "err", text: "Fix invalid JSON in Structured Sections before appending a template." });
    }
  };

  return (
    <div className="grid-2" style={{ alignItems: "start" }}>
      <div className="card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", marginBottom: "0.9rem" }}>
          <h3 style={{ margin: 0 }}>CMS: Normal Pages ({pages.length})</h3>
          <button type="button" className="btn btn-ghost btn-sm" onClick={resetForm}>
            + New Page
          </button>
        </div>
        <p style={{ fontSize: "0.85rem" }}>
          Public edge-cached feed served at <code>/api/public/pages</code> (supports <code>?slug=about</code>).
        </p>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Slug &amp; Title</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {pages.length === 0 ? (
                <tr>
                  <td colSpan={3}>No CMS pages yet. Add <code>home</code>, <code>about</code>, or <code>get-involved</code>.</td>
                </tr>
              ) : (
                pages.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <strong className="mono">{p.slug}</strong>
                      <div style={{ fontSize: "0.85rem" }}>{p.title}</div>
                    </td>
                    <td className="mono">
                      <span className={`tag ${p.published === 1 ? "tag--ok" : "tag--warn"}`}>
                        {p.published === 1 ? "pub" : "draft"} v{p.version}
                      </span>
                    </td>
                    <td>
                      <div style={{ display: "flex", gap: "0.35rem" }}>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => selectForEdit(p)}>
                          Edit
                        </button>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => handlePreview(p.slug)}>
                          Preview
                        </button>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => handleDelete(p.slug)}>
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <form onSubmit={handleSave} className="card">
        <h3 style={{ marginTop: 0 }}>{expectedVersion ? `Edit Page: ${slug}` : "Create / Update Normal Page"}</h3>
        <div className="grid-2">
          <div className="field">
            <label htmlFor="pg-slug">Page Slug *</label>
            <input
              id="pg-slug"
              required
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              placeholder="about, get-involved, home..."
            />
          </div>
          <div className="field">
            <label htmlFor="pg-eyebrow">Eyebrow</label>
            <input
              id="pg-eyebrow"
              value={eyebrow}
              onChange={(e) => setEyebrow(e.target.value)}
              placeholder="Our Mission"
            />
          </div>
        </div>

        <div className="field">
          <label htmlFor="pg-title">Heading Title *</label>
          <input id="pg-title" required value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>

        <div className="field">
          <label htmlFor="pg-hero">Hero Image URL (B2 public URL or https://)</label>
          <input
            id="pg-hero"
            value={heroImageUrl}
            onChange={(e) => setHeroImageUrl(e.target.value)}
            placeholder="/api/media/public/..."
          />
        </div>

        <div className="field">
          <label htmlFor="pg-sum">Summary / Lead Paragraph</label>
          <textarea id="pg-sum" value={summary} onChange={(e) => setSummary(e.target.value)} />
        </div>

        <div className="field">
          <label htmlFor="pg-body">Page Body (Markdown)</label>
          <textarea id="pg-body" value={bodyMd} onChange={(e) => setBodyMd(e.target.value)} />
        </div>

        <div className="grid-2">
          <div className="field">
            <label htmlFor="pg-seot">SEO Title</label>
            <input id="pg-seot" value={seoTitle} onChange={(e) => setSeoTitle(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="pg-seod">SEO Description</label>
            <input id="pg-seod" value={seoDescription} onChange={(e) => setSeoDescription(e.target.value)} />
          </div>
        </div>

        <div className="field">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", marginBottom: "0.35rem" }}>
            <label htmlFor="pg-sec" style={{ margin: 0 }}>Structured Sections (JSON array)</label>
            <button type="button" className="btn btn-ghost btn-sm" onClick={appendSectionTemplate}>
              + Append Section Template
            </button>
          </div>
          <textarea
            id="pg-sec"
            className="mono"
            style={{ fontSize: "0.78rem" }}
            value={sectionsJson}
            onChange={(e) => setSectionsJson(e.target.value)}
          />
        </div>

        <label style={{ display: "flex", alignItems: "center", gap: "0.45rem", marginBottom: "0.9rem" }}>
          <input type="checkbox" checked={published} onChange={(e) => setPublished(e.target.checked)} />
          Published to <code>/api/public/pages</code>
        </label>

        <button type="submit" className="btn btn-primary btn-sm">
          Save Normal Page
        </button>
      </form>
    </div>
  );
}
