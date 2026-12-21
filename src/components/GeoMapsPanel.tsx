import { useCallback, useEffect, useMemo, useState } from "react";
import { isCoreAdmin as checkCoreAdmin } from "../lib/rbac";
import type { ChapterRecord, SessionUser } from "../lib/types";

interface Props {
  user: SessionUser;
  onBanner: (b: { kind: "ok" | "err"; text: string }) => void;
}

interface GeoMapResponse {
  geoMap: {
    title: string;
    summary: string;
    centerLat: number | null;
    centerLng: number | null;
    zoom: number | null;
    attribution: string;
    geojsonText: string;
    published: boolean;
  } | null;
}

type ChapterWithCount = ChapterRecord & { member_count: number };

const SAMPLE_GEOJSON = JSON.stringify(
  {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        geometry: { type: "Point", coordinates: [79.0882, 21.1458] },
        properties: {
          name: "Nagpur field site",
          category: "Fossil site",
          region: "Maharashtra",
          period: "Neogene",
          ageMa: 12,
          sub: "Fossil locality",
          description: "Siwalik fossil locality — why it matters and how to visit.",
        },
      },
      {
        type: "Feature",
        geometry: {
          type: "Polygon",
          coordinates: [
            [
              [78.9, 21.0],
              [79.3, 21.0],
              [79.3, 21.3],
              [78.9, 21.3],
              [78.9, 21.0],
            ],
          ],
        },
        properties: { name: "Study area", category: "Field area", description: "Chapter study-area boundary." },
      },
    ],
  },
  null,
  2,
);

export default function GeoMapsPanel({ user, onBanner }: Props) {
  const isCoreAdmin = checkCoreAdmin(user);
  const [chapters, setChapters] = useState<ChapterWithCount[]>([]);
  const [selectedCode, setSelectedCode] = useState("");
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [centerLat, setCenterLat] = useState("");
  const [centerLng, setCenterLng] = useState("");
  const [zoom, setZoom] = useState("");
  const [attribution, setAttribution] = useState("");
  const [geojsonText, setGeojsonText] = useState("");
  const [published, setPublished] = useState(false);
  const [hasSavedMap, setHasSavedMap] = useState(false);
  const [busy, setBusy] = useState(false);

  // Quick-add point state
  const [qName, setQName] = useState("");
  const [qLat, setQLat] = useState("");
  const [qLng, setQLng] = useState("");
  const [qCategory, setQCategory] = useState("");
  const [qRegion, setQRegion] = useState("");
  const [qDescription, setQDescription] = useState("");
  const [qAgeMa, setQAgeMa] = useState("");
  const [qPeriod, setQPeriod] = useState("");
  const [qSub, setQSub] = useState("");
  const [qLink, setQLink] = useState("");
  const [qVisiting, setQVisiting] = useState("");
  const [qDesignations, setQDesignations] = useState("");
  const [qPinned, setQPinned] = useState("");
  const [qImage, setQImage] = useState("");
  const [qThumb, setQThumb] = useState("");
  const [qArtist, setQArtist] = useState("");
  const [qLicense, setQLicense] = useState("");
  const [qLicenseUrl, setQLicenseUrl] = useState("");
  const [qPhotoPage, setQPhotoPage] = useState("");

  const editableChapters = useMemo(
    () =>
      chapters.filter(
        (c) =>
          isCoreAdmin ||
          Boolean(user.chapterCode && c.code.toLowerCase() === user.chapterCode.toLowerCase()),
      ),
    [chapters, isCoreAdmin, user.chapterCode],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const res = await fetch("/api/chapters?include=members");
      if (!res.ok || cancelled) return;
      const data = (await res.json().catch(() => ({}))) as { chapters?: ChapterWithCount[] };
      if (!cancelled) setChapters(data.chapters || []);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (selectedCode || editableChapters.length === 0) return;
    const own = user.chapterCode
      ? editableChapters.find((c) => c.code.toLowerCase() === user.chapterCode?.toLowerCase())
      : undefined;
    setSelectedCode(own?.code || editableChapters[0].code);
  }, [editableChapters, selectedCode, user.chapterCode]);

  const resetForm = useCallback(() => {
    setTitle("");
    setSummary("");
    setCenterLat("");
    setCenterLng("");
    setZoom("");
    setAttribution("");
    setGeojsonText("");
    setPublished(false);
    setHasSavedMap(false);
  }, []);

  const loadGeoMap = useCallback(
    async (code: string) => {
      if (!code) return;
      const res = await fetch(`/api/chapters/${encodeURIComponent(code)}/geo-map`);
      if (!res.ok) {
        onBanner({ kind: "err", text: "Failed to load the chapter geo map." });
        return;
      }
      const data = (await res.json().catch(() => ({}))) as GeoMapResponse;
      resetForm();
      if (data.geoMap) {
        setTitle(data.geoMap.title);
        setSummary(data.geoMap.summary);
        setCenterLat(data.geoMap.centerLat === null ? "" : String(data.geoMap.centerLat));
        setCenterLng(data.geoMap.centerLng === null ? "" : String(data.geoMap.centerLng));
        setZoom(data.geoMap.zoom === null ? "" : String(data.geoMap.zoom));
        setAttribution(data.geoMap.attribution);
        setGeojsonText(data.geoMap.geojsonText);
        setPublished(data.geoMap.published);
        setHasSavedMap(true);
      }
    },
    [onBanner, resetForm],
  );

  useEffect(() => {
    if (selectedCode) loadGeoMap(selectedCode);
  }, [selectedCode, loadGeoMap]);

  const parsedGeojson = useMemo((): { type: string; features: unknown[] } | null => {
    if (!geojsonText.trim()) return null;
    try {
      const parsed = JSON.parse(geojsonText) as { type?: string; features?: unknown[] };
      if (parsed.type === "FeatureCollection" && Array.isArray(parsed.features)) {
        return { type: "FeatureCollection", features: parsed.features };
      }
      if (parsed.type === "Feature") return { type: "FeatureCollection", features: [parsed] };
      return null;
    } catch {
      return null;
    }
  }, [geojsonText]);

  const featureCount = parsedGeojson ? parsedGeojson.features.length : null;

  const categories = useMemo(() => {
    if (!parsedGeojson) return [];
    const seen = new Set<string>();
    for (const f of parsedGeojson.features as Array<{ properties?: Record<string, unknown> }>) {
      const cat = typeof f?.properties?.category === "string" ? f.properties.category.trim() : "";
      if (cat) seen.add(cat);
    }
    return [...seen];
  }, [parsedGeojson]);

  const numberOrNull = (value: string) => {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : Number.NaN;
  };

  const handleSave = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!selectedCode) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/chapters/${encodeURIComponent(selectedCode)}/geo-map`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title,
          summary,
          centerLat: numberOrNull(centerLat),
          centerLng: numberOrNull(centerLng),
          zoom: numberOrNull(zoom),
          attribution,
          geojsonText,
          published,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        onBanner({ kind: "err", text: data.error || "Failed to save geo map." });
        return;
      }
      setHasSavedMap(true);
      onBanner({
        kind: "ok",
        text: published
          ? `Published geo map for ${selectedCode.toUpperCase()} — igymweb chapter and homepage maps will show it once deployed.`
          : `Saved draft geo map for ${selectedCode.toUpperCase()}.`,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!selectedCode) return;
    if (!window.confirm(`Delete the geo map for ${selectedCode.toUpperCase()}? This cannot be undone.`)) return;
    const res = await fetch(`/api/chapters/${encodeURIComponent(selectedCode)}/geo-map`, {
      method: "DELETE",
    });
    if (!res.ok) {
      onBanner({ kind: "err", text: "Failed to delete geo map." });
      return;
    }
    resetForm();
    onBanner({ kind: "ok", text: `Deleted the ${selectedCode.toUpperCase()} geo map.` });
  };

  const handleAppendPoint = () => {
    const name = qName.trim();
    const lat = Number(qLat);
    const lng = Number(qLng);
    if (!name || !Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      onBanner({ kind: "err", text: "Quick-add needs a name and valid latitude/longitude." });
      return;
    }
    const ageMa = qAgeMa.trim() ? Number(qAgeMa) : null;
    if (ageMa !== null && (!Number.isFinite(ageMa) || ageMa < 0 || ageMa > 4500)) {
      onBanner({ kind: "err", text: "Age (Ma) must be a number between 0 and 4500." });
      return;
    }
    const base =
      parsedGeojson ??
      ({ type: "FeatureCollection", features: [] } as { type: string; features: unknown[] });
    const next = {
      type: "FeatureCollection",
      features: [
        ...base.features,
        {
          type: "Feature",
          geometry: { type: "Point", coordinates: [lng, lat] },
          properties: {
            name,
            category: qCategory.trim(),
            region: qRegion.trim(),
            description: qDescription.trim(),
            ...(qSub.trim() ? { sub: qSub.trim() } : {}),
            ...(qPeriod.trim() ? { period: qPeriod.trim() } : {}),
            ...(ageMa !== null ? { ageMa } : {}),
            ...(qVisiting.trim() ? { visiting: qVisiting.trim() } : {}),
            ...(qDesignations.trim() ? { designations: qDesignations.trim() } : {}),
            ...(qPinned.trim() ? { pinnedAt: qPinned.trim() } : {}),
            ...(qLink.trim() ? { linkUrl: qLink.trim() } : {}),
            ...(qImage.trim() ? { imageUrl: qImage.trim() } : {}),
            ...(qThumb.trim() ? { thumbUrl: qThumb.trim() } : {}),
            ...(qArtist.trim() ? { photoArtist: qArtist.trim() } : {}),
            ...(qLicense.trim() ? { photoLicense: qLicense.trim() } : {}),
            ...(qLicenseUrl.trim() ? { photoLicenseUrl: qLicenseUrl.trim() } : {}),
            ...(qPhotoPage.trim() ? { photoPage: qPhotoPage.trim() } : {}),
          },
        },
      ],
    };
    setGeojsonText(JSON.stringify(next, null, 2));
    setQName("");
    setQLat("");
    setQLng("");
    setQDescription("");
    setQAgeMa("");
    setQPeriod("");
    setQSub("");
    setQLink("");
    setQVisiting("");
    setQDesignations("");
    setQPinned("");
    setQImage("");
    setQThumb("");
    setQArtist("");
    setQLicense("");
    setQLicenseUrl("");
    setQPhotoPage("");
    onBanner({ kind: "ok", text: `Added point "${name}" to the GeoJSON below — remember to Save.` });
  };

  const handleLoadTemplate = () => {
    if (geojsonText.trim() && !window.confirm("Replace the current GeoJSON with the sample template?")) return;
    setGeojsonText(SAMPLE_GEOJSON);
  };

  const handleDownloadGeojson = () => {
    if (!geojsonText.trim()) return;
    const blob = new Blob([geojsonText], { type: "application/geo+json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${selectedCode || "chapter"}-geo-map.geojson`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (chapters.length > 0 && editableChapters.length === 0) {
    return (
      <div className="card">
        <h3 style={{ marginTop: 0 }}>Chapter Geo Maps</h3>
        <p style={{ margin: 0 }}>Your account does not manage any chapter, so there is no geo map you can edit.</p>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
      <form onSubmit={handleSave} className="card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", flexWrap: "wrap", marginBottom: "0.75rem" }}>
          <h3 style={{ margin: 0 }}>Chapter map</h3>
          <div style={{ display: "flex", gap: "0.5rem", alignItems: "center", flexWrap: "wrap" }}>
            {published && hasSavedMap && (
              <a
                href={`https://i-gymyouth.org/${encodeURIComponent(selectedCode)}#geo-map`}
                target="_blank"
                rel="noopener noreferrer"
                className="mono"
                style={{ fontSize: "0.8rem" }}
              >
                View on i-gymyouth.org &#8599;
              </a>
            )}
            <select
              aria-label="Chapter"
              value={selectedCode}
              onChange={(e) => setSelectedCode(e.target.value)}
            >
              {editableChapters.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name} ({c.code.toUpperCase()})
                </option>
              ))}
            </select>
          </div>
        </div>

        <p className="geo-count">
          {featureCount ? `${featureCount} site${featureCount === 1 ? "" : "s"} on this map` : "No sites yet. Add one below, then save."}
          {categories.length > 0 ? ` · ${categories.join(", ")}` : ""}
        </p>

          <div className="field">
            <label htmlFor="geo-title">Map title</label>
            <input
              id="geo-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Field sites of the India chapter"
            />
          </div>

        <div className="field">
          <label htmlFor="geo-summary">Summary</label>
          <textarea id="geo-summary" value={summary} onChange={(e) => setSummary(e.target.value)} />
        </div>


        <details className="geo-advanced">
          <summary>Advanced: GeoJSON, credit line and map position</summary>
          <p style={{ fontSize: "0.84rem" }}>
          One structured map per chapter: paste a GeoJSON <strong>FeatureCollection</strong> (or a single
          Feature). Feature properties: <code>name</code>, <code>description</code>, <code>category</code>,{" "}
          <code>region</code>, <code>sub</code>, <code>period</code>, <code>ageText</code>, <code>ageMa</code> (numeric age in millions of years, drives the deep-time bar), <code>visiting</code>,{" "}
          <code>designations</code>, <code>pinnedAt</code>, <code>linkUrl</code>, <code>imageUrl</code>,{" "}
          <code>thumbUrl</code>, <code>photoArtist</code>, <code>photoLicense</code>, <code>photoLicenseUrl</code>,{" "}
          <code>photoPage</code> (all optional except name; a valid feature-level <code>id</code> slug is
          preserved). Point, MultiPoint, LineString, MultiLineString, Polygon, and MultiPolygon
          geometries are accepted (max 500 features). Published maps appear on the chapter page at{" "}
          <code>i-gymyouth.org/&lt;chapter-code&gt;#geo-map</code> and in the homepage global map.
        </p>
          <div className="field">
            <label htmlFor="geo-attr">Credit line</label>
            <input
              id="geo-attr"
              value={attribution}
              onChange={(e) => setAttribution(e.target.value)}
              placeholder="Data: I-GYM India chapter"
            />
          </div>
        <div className="grid-3">
          <div className="field">
            <label htmlFor="geo-clat">Center Latitude (optional)</label>
            <input id="geo-clat" type="number" step="any" value={centerLat} onChange={(e) => setCenterLat(e.target.value)} placeholder="21.1458" />
          </div>
          <div className="field">
            <label htmlFor="geo-clng">Center Longitude (optional)</label>
            <input id="geo-clng" type="number" step="any" value={centerLng} onChange={(e) => setCenterLng(e.target.value)} placeholder="79.0882" />
          </div>
          <div className="field">
            <label htmlFor="geo-zoom">Zoom 0–18 (optional)</label>
            <input id="geo-zoom" type="number" step="any" min="0" max="18" value={zoom} onChange={(e) => setZoom(e.target.value)} placeholder="Auto-fit" />
          </div>
        </div>

        <div className="field">
          <label htmlFor="geo-json">
            GeoJSON {featureCount !== null ? `(${featureCount} feature${featureCount === 1 ? "" : "s"})` : ""}
            {categories.length > 0 ? ` — categories: ${categories.join(", ")}` : ""}
          </label>
          <textarea
            id="geo-json"
            className="mono"
            style={{ fontSize: "0.78rem", minHeight: "180px" }}
            value={geojsonText}
            onChange={(e) => setGeojsonText(e.target.value)}
            placeholder={SAMPLE_GEOJSON}
          />
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginTop: "0.45rem" }}>
            <button type="button" onClick={handleLoadTemplate} className="btn btn-ghost btn-sm">
              Load an example
            </button>
            <button type="button" onClick={handleDownloadGeojson} className="btn btn-ghost btn-sm" disabled={!geojsonText.trim()}>
              Download GeoJSON
            </button>
          </div>
        </div>

        </details>

        <label style={{ display: "flex", alignItems: "center", gap: "0.45rem", marginBottom: "0.85rem" }}>
          <input type="checkbox" checked={published} onChange={(e) => setPublished(e.target.checked)} />
          Show this map on i-gymyouth.org (chapter page and world map)
        </label>

        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !selectedCode}>
            {busy ? "Saving…" : "Save map"}
          </button>
          {hasSavedMap && (
            <button type="button" onClick={handleDelete} className="btn btn-ghost btn-sm">
              Delete map
            </button>
          )}
        </div>
      </form>

      <div className="card">
        <h3 style={{ marginTop: 0 }}>Add a site</h3>
        <p style={{ fontSize: "0.84rem" }}>
          Add a place by its name and coordinates. It is added to the map above; press Save map to keep it.
        </p>
        <div className="grid-3">
          <div className="field">
            <label htmlFor="q-name">Site Name *</label>
            <input id="q-name" value={qName} onChange={(e) => setQName(e.target.value)} placeholder="Burgess Shale" />
          </div>
          <div className="field">
            <label htmlFor="q-cat">Category</label>
            <input id="q-cat" value={qCategory} onChange={(e) => setQCategory(e.target.value)} placeholder="Fossil site" />
          </div>
          <div className="field">
            <label htmlFor="q-region">Region</label>
            <input id="q-region" value={qRegion} onChange={(e) => setQRegion(e.target.value)} placeholder="British Columbia" />
          </div>
        </div>
        <div className="grid-2">
          <div className="field">
            <label htmlFor="q-lat">Latitude *</label>
            <input id="q-lat" type="number" step="any" value={qLat} onChange={(e) => setQLat(e.target.value)} placeholder="51.3958" />
          </div>
          <div className="field">
            <label htmlFor="q-lng">Longitude *</label>
            <input id="q-lng" type="number" step="any" value={qLng} onChange={(e) => setQLng(e.target.value)} placeholder="-116.4889" />
          </div>
        </div>
        <div className="field">
          <label htmlFor="q-desc">Description</label>
          <textarea id="q-desc" value={qDescription} onChange={(e) => setQDescription(e.target.value)} />
        </div>
        <details style={{ marginBottom: "0.85rem" }}>
          <summary style={{ cursor: "pointer", fontWeight: 600, marginBottom: "0.75rem" }}>
            More fields (optional — deep-time, visiting info, links, photo credits)
          </summary>
          <div className="grid-3">
            <div className="field">
              <label htmlFor="q-age">Age (Ma, millions of years)</label>
              <input id="q-age" type="number" step="any" min="0" max="4500" value={qAgeMa} onChange={(e) => setQAgeMa(e.target.value)} placeholder="505" />
            </div>
            <div className="field">
              <label htmlFor="q-period">Geologic Period</label>
              <input id="q-period" value={qPeriod} onChange={(e) => setQPeriod(e.target.value)} placeholder="Cambrian" />
            </div>
            <div className="field">
              <label htmlFor="q-sub">Sub-kind</label>
              <input id="q-sub" value={qSub} onChange={(e) => setQSub(e.target.value)} placeholder="Impact crater" />
            </div>
            <div className="field">
              <label htmlFor="q-visit">Visiting</label>
              <input id="q-visit" value={qVisiting} onChange={(e) => setQVisiting(e.target.value)} placeholder="Guided hikes only, in summer" />
            </div>
            <div className="field">
              <label htmlFor="q-desig">Designations</label>
              <input id="q-desig" value={qDesignations} onChange={(e) => setQDesignations(e.target.value)} placeholder="UNESCO World Heritage; National park" />
            </div>
            <div className="field">
              <label htmlFor="q-pin">Pinned At</label>
              <input id="q-pin" value={qPinned} onChange={(e) => setQPinned(e.target.value)} placeholder="Field, Yoho National Park" />
            </div>
          </div>
          <div className="grid-2">
            <div className="field">
              <label htmlFor="q-link">Read More Link</label>
              <input id="q-link" type="url" value={qLink} onChange={(e) => setQLink(e.target.value)} placeholder="https://en.wikipedia.org/wiki/…" />
            </div>
            <div className="field">
              <label htmlFor="q-image">Photo URL</label>
              <input id="q-image" value={qImage} onChange={(e) => setQImage(e.target.value)} placeholder="/api/media/public/… or https://…" />
            </div>
            <div className="field">
              <label htmlFor="q-thumb">Thumbnail URL</label>
              <input id="q-thumb" value={qThumb} onChange={(e) => setQThumb(e.target.value)} placeholder="Optional smaller derivative" />
            </div>
            <div className="field">
              <label htmlFor="q-artist">Photo Artist</label>
              <input id="q-artist" value={qArtist} onChange={(e) => setQArtist(e.target.value)} placeholder="Martin R. Smith" />
            </div>
            <div className="field">
              <label htmlFor="q-lic">Photo License</label>
              <input id="q-lic" value={qLicense} onChange={(e) => setQLicense(e.target.value)} placeholder="CC0" />
            </div>
            <div className="field">
              <label htmlFor="q-licurl">License URL</label>
              <input id="q-licurl" type="url" value={qLicenseUrl} onChange={(e) => setQLicenseUrl(e.target.value)} placeholder="https://creativecommons.org/…" />
            </div>
            <div className="field">
              <label htmlFor="q-photopage">Photo Page</label>
              <input id="q-photopage" type="url" value={qPhotoPage} onChange={(e) => setQPhotoPage(e.target.value)} placeholder="https://commons.wikimedia.org/…" />
            </div>
          </div>
        </details>
        <button type="button" onClick={handleAppendPoint} className="btn btn-ghost btn-sm">
          Add to map
        </button>
      </div>
    </div>
  );
}
