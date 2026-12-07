import { useEffect, useState } from "react";
import { parseChapterCustomContent } from "../lib/chapters-custom";
import type { ChapterCustomLink, ChapterRecord } from "../lib/types";

interface Props {
  chapter: ChapterRecord;
  canEdit: boolean;
  onSaved: () => Promise<void>;
  onBanner: (b: { kind: "ok" | "err"; text: string }) => void;
}

const EMPTY_LINK: ChapterCustomLink = {
  label: "",
  href: "",
  primary: false,
  external: true,
  download: "",
};

const CANADA_ATLAS_PRESET = {
  eyebrow: "Chapter showcase",
  title: "Geological Sites of Canada",
  description:
    "An interactive atlas built by the I-GYM Canadian Chapter featuring 73 fossil sites, rock and mineral localities, landforms, and museums across all 13 provinces and territories.",
  embedUrl: "/ca/geological-sites-of-canada.html",
  embedTitle: "Geological Sites of Canada — I-GYM Canadian Chapter",
  links: [
    {
      label: "Open full-screen",
      href: "/ca/geological-sites-of-canada.html",
      primary: true,
      external: true,
    },
    {
      label: "Download CSV",
      href: "/ca/geological-sites-of-canada.csv",
      download: "geological-sites-of-canada.csv",
    },
    {
      label: "Photo credits",
      href: "/ca/photo-credits.txt",
      external: true,
    },
  ],
};

export default function ChapterShowcaseEditor({ chapter, canEdit, onSaved, onBanner }: Props) {
  const [name, setName] = useState(chapter.name);
  const [flag, setFlag] = useState(chapter.flag || "");
  const [lat, setLat] = useState(chapter.lat !== null && chapter.lat !== undefined ? String(chapter.lat) : "");
  const [lng, setLng] = useState(chapter.lng !== null && chapter.lng !== undefined ? String(chapter.lng) : "");

  const [eyebrow, setEyebrow] = useState("Chapter showcase");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [embedUrl, setEmbedUrl] = useState("");
  const [embedTitle, setEmbedTitle] = useState("");
  const [links, setLinks] = useState<ChapterCustomLink[]>([]);
  const [customHtml, setCustomHtml] = useState(chapter.custom_html || "");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setName(chapter.name);
    setFlag(chapter.flag || "");
    setLat(chapter.lat !== null && chapter.lat !== undefined ? String(chapter.lat) : "");
    setLng(chapter.lng !== null && chapter.lng !== undefined ? String(chapter.lng) : "");
    setCustomHtml(chapter.custom_html || "");

    const parsed = parseChapterCustomContent(chapter.custom_json);
    if (parsed) {
      setEyebrow(parsed.eyebrow);
      setTitle(parsed.title);
      setDescription(parsed.description);
      setEmbedUrl(parsed.embedUrl);
      setEmbedTitle(parsed.embedTitle);
      setLinks(parsed.links);
    } else {
      setEyebrow("Chapter showcase");
      setTitle("");
      setDescription("");
      setEmbedUrl("");
      setEmbedTitle("");
      setLinks([]);
    }
  }, [chapter]);

  const updateLink = (idx: number, patch: Partial<ChapterCustomLink>) => {
    setLinks((prev) => prev.map((item, i) => (i === idx ? { ...item, ...patch } : item)));
  };

  const applyPreset = () => {
    setEyebrow(CANADA_ATLAS_PRESET.eyebrow);
    setTitle(CANADA_ATLAS_PRESET.title);
    setDescription(CANADA_ATLAS_PRESET.description);
    setEmbedUrl(CANADA_ATLAS_PRESET.embedUrl);
    setEmbedTitle(CANADA_ATLAS_PRESET.embedTitle);
    setLinks(CANADA_ATLAS_PRESET.links.map((l) => ({ ...l })));
  };

  const handleSave = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSaving(true);
    try {
      const customJson =
        title.trim() || embedUrl.trim() || description.trim() || links.length > 0
          ? { eyebrow, title, description, embedUrl, embedTitle, links }
          : null;

      const res = await fetch("/api/chapters", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          code: chapter.code,
          name,
          flag,
          lat: lat.trim() === "" ? null : Number(lat),
          lng: lng.trim() === "" ? null : Number(lng),
          customJson,
          customHtml,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        onBanner({ kind: "err", text: data.error || "Failed to save chapter showcase." });
        return;
      }
      onBanner({ kind: "ok", text: `Saved coordinates & showcase for ${chapter.code.toUpperCase()}.` });
      await onSaved();
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="card" style={{ background: "var(--stone)" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", flexWrap: "wrap", marginBottom: "0.75rem" }}>
        <div>
          <span className="eyebrow" style={{ marginBottom: "0.2rem" }}>
            Chapter Page &amp; Geo Map CMS · {chapter.code.toUpperCase()}
          </span>
          <h4 style={{ margin: 0 }}>
            {chapter.flag ? `${chapter.flag} ` : ""}
            {chapter.name} Showcase &amp; Map Coordinates
          </h4>
        </div>
        {canEdit && (chapter.code === "ca" || !title) && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={applyPreset}>
            Load Canada Atlas Structure
          </button>
        )}
      </div>

      <div className="grid-3">
        <div className="field">
          <label htmlFor="ed-ch-name">Country / Chapter Name</label>
          <input id="ed-ch-name" value={name} disabled={!canEdit} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="ed-ch-lat">Map Latitude (-90..90)</label>
          <input
            id="ed-ch-lat"
            value={lat}
            disabled={!canEdit}
            onChange={(e) => setLat(e.target.value)}
            placeholder="56.1304"
          />
        </div>
        <div className="field">
          <label htmlFor="ed-ch-lng">Map Longitude (-180..180)</label>
          <input
            id="ed-ch-lng"
            value={lng}
            disabled={!canEdit}
            onChange={(e) => setLng(e.target.value)}
            placeholder="-106.3468"
          />
        </div>
      </div>

      <div className="grid-2">
        <div className="field">
          <label htmlFor="sh-eyebrow">Showcase Eyebrow</label>
          <input
            id="sh-eyebrow"
            value={eyebrow}
            disabled={!canEdit}
            onChange={(e) => setEyebrow(e.target.value)}
            placeholder="Chapter showcase"
          />
        </div>
        <div className="field">
          <label htmlFor="sh-title">Showcase Section Title</label>
          <input
            id="sh-title"
            value={title}
            disabled={!canEdit}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Geological Sites of Canada"
          />
        </div>
      </div>

      <div className="field">
        <label htmlFor="sh-desc">Showcase Description</label>
        <textarea
          id="sh-desc"
          value={description}
          disabled={!canEdit}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Summary shown above the interactive geo map or custom chapter feature..."
        />
      </div>

      <div className="grid-2">
        <div className="field">
          <label htmlFor="sh-embed-url">Interactive Geo Map / Iframe URL</label>
          <input
            id="sh-embed-url"
            value={embedUrl}
            disabled={!canEdit}
            onChange={(e) => setEmbedUrl(e.target.value)}
            placeholder="/ca/geological-sites-of-canada.html or https://..."
          />
        </div>
        <div className="field">
          <label htmlFor="sh-embed-title">Iframe Accessible Title</label>
          <input
            id="sh-embed-title"
            value={embedTitle}
            disabled={!canEdit}
            onChange={(e) => setEmbedTitle(e.target.value)}
            placeholder="Geological Sites of Canada — I-GYM Canadian Chapter"
          />
        </div>
      </div>

      <div style={{ marginBottom: "1rem" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.45rem" }}>
          <strong style={{ fontSize: "0.86rem" }}>Showcase Action / Download Links ({links.length})</strong>
          {canEdit && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setLinks((prev) => [...prev, { ...EMPTY_LINK }])}
            >
              + Add Link Button
            </button>
          )}
        </div>
        {links.map((lk, idx) => (
          <div
            key={idx}
            style={{
              display: "grid",
              gridTemplateColumns: "1.1fr 1.6fr 0.9fr auto",
              gap: "0.5rem",
              alignItems: "center",
              marginBottom: "0.45rem",
              padding: "0.5rem",
              background: "var(--paper)",
              border: "1px solid var(--line)",
            }}
          >
            <input
              value={lk.label}
              disabled={!canEdit}
              placeholder="Label (Open full-screen)"
              onChange={(e) => updateLink(idx, { label: e.target.value })}
            />
            <input
              value={lk.href}
              disabled={!canEdit}
              placeholder="/ca/geological-sites-of-canada.html"
              onChange={(e) => updateLink(idx, { href: e.target.value })}
            />
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", fontSize: "0.75rem" }}>
              <label style={{ display: "inline-flex", alignItems: "center", gap: "0.2rem", margin: 0 }}>
                <input
                  type="checkbox"
                  checked={Boolean(lk.primary)}
                  disabled={!canEdit}
                  onChange={(e) => updateLink(idx, { primary: e.target.checked })}
                />
                Primary
              </label>
              <label style={{ display: "inline-flex", alignItems: "center", gap: "0.2rem", margin: 0 }}>
                <input
                  type="checkbox"
                  checked={Boolean(lk.external)}
                  disabled={!canEdit}
                  onChange={(e) => updateLink(idx, { external: e.target.checked })}
                />
                Ext
              </label>
              <input
                value={lk.download || ""}
                disabled={!canEdit}
                placeholder="download file"
                style={{ width: "105px", fontSize: "0.72rem", padding: "0.2rem 0.35rem" }}
                onChange={(e) => updateLink(idx, { download: e.target.value })}
              />
            </div>
            {canEdit && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setLinks((prev) => prev.filter((_, i) => i !== idx))}
              >
                Remove
              </button>
            )}
          </div>
        ))}
      </div>

      <details style={{ marginBottom: "0.85rem" }}>
        <summary style={{ cursor: "pointer", fontSize: "0.84rem", fontWeight: 600 }}>
          Optional Raw Extra HTML (`custom_html`)
        </summary>
        <div className="field" style={{ marginTop: "0.5rem" }}>
          <textarea
            className="mono"
            style={{ fontSize: "0.78rem" }}
            value={customHtml}
            disabled={!canEdit}
            onChange={(e) => setCustomHtml(e.target.value)}
            placeholder="Optional custom HTML supplement..."
          />
        </div>
      </details>

      {canEdit ? (
        <button type="submit" disabled={saving} className="btn btn-primary btn-sm">
          {saving ? "Saving..." : `Save ${chapter.code.toUpperCase()} Coordinates & Showcase`}
        </button>
      ) : (
        <p className="mono" style={{ fontSize: "0.8rem", margin: 0 }}>
          Read-only: only Core Admin or {chapter.code.toUpperCase()} Coordinator can edit this chapter showcase.
        </p>
      )}
    </form>
  );
}
