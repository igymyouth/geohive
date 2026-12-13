import { useCallback, useEffect, useState } from "react";
import { uploadGeoHiveMedia, type SerializedMediaAsset } from "../lib/client-media";
import { isCoreAdmin as checkCoreAdmin, isGlobalMediaAdmin as checkGlobalMediaAdmin } from "../lib/rbac";
import type { SessionUser } from "../lib/types";

interface Props {
  user: SessionUser;
  onBanner: (b: { kind: "ok" | "err"; text: string }) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function MediaLibraryPanel({ user, onBanner }: Props) {
  const isCoreAdmin = checkCoreAdmin(user);
  // Global media admins choose any chapter scope (or global) like Core Admins do.
  const canChooseChapter = isCoreAdmin || checkGlobalMediaAdmin(user);
  const [b2Configured, setB2Configured] = useState(true);
  const [assets, setAssets] = useState<SerializedMediaAsset[]>([]);
  const [visibilityFilter, setVisibilityFilter] = useState<"all" | "public" | "tlm">("all");
  const [search, setSearch] = useState("");

  // Upload form state
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [visibility, setVisibility] = useState<"public" | "tlm">("public");
  const [chapterCode, setChapterCode] = useState(user.chapterCode || "");
  const [convertWebp, setConvertWebp] = useState(true);
  const [maxWidth, setMaxWidth] = useState(1600);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  // Absolute public URLs and failures from the most recent batch upload.
  const [batchUrls, setBatchUrls] = useState<string[]>([]);
  const [batchFailures, setBatchFailures] = useState<string[]>([]);

  const loadAssets = useCallback(async () => {
    const qs = visibilityFilter === "all" ? "" : `?visibility=${visibilityFilter}`;
    const res = await fetch(`/api/media${qs}`);
    if (res.ok) {
      const data = (await res.json()) as {
        b2Configured: boolean;
        assets: SerializedMediaAsset[];
      };
      setB2Configured(Boolean(data.b2Configured));
      setAssets(data.assets || []);
    }
  }, [visibilityFilter]);

  useEffect(() => {
    loadAssets();
  }, [loadAssets]);

  const handleUpload = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (selectedFiles.length === 0) return;

    setUploading(true);
    setBatchUrls([]);
    setBatchFailures([]);
    const urls: string[] = [];
    const failures: string[] = [];
    let lastOk: { asset: SerializedMediaAsset; convertedWebp: boolean } | null = null;
    // Sequential on purpose: one worker -> B2 stream at a time keeps uploads reliable.
    for (let i = 0; i < selectedFiles.length; i++) {
      const file = selectedFiles[i];
      setProgress({ done: i, total: selectedFiles.length });
      try {
        const result = await uploadGeoHiveMedia({
          file,
          visibility,
          chapterCode: canChooseChapter ? chapterCode || null : user.chapterCode,
          convertWebp,
          maxWidth,
        });
        lastOk = result;
        if (result.asset.publicUrl) {
          urls.push(new URL(result.asset.publicUrl, window.location.origin).href);
        }
      } catch (err) {
        failures.push(`${file.name}: ${err instanceof Error ? err.message : "Upload failed."}`);
      }
    }
    setProgress(null);
    setSelectedFiles([]);
    const inputEl = document.getElementById("media-file-input") as HTMLInputElement | null;
    if (inputEl) inputEl.value = "";
    setBatchUrls(urls);
    setBatchFailures(failures);

    if (selectedFiles.length === 1 && lastOk) {
      onBanner({
        kind: "ok",
        text: `Uploaded ${lastOk.asset.filename} (${formatBytes(lastOk.asset.bytes)})${lastOk.convertedWebp ? " · optimized to WebP" : ""}.`,
      });
    } else if (failures.length === 0) {
      onBanner({ kind: "ok", text: `Uploaded ${selectedFiles.length} files.` });
    } else {
      onBanner({
        kind: "err",
        text: `Uploaded ${selectedFiles.length - failures.length} of ${selectedFiles.length} files. First error: ${failures[0]}`,
      });
    }
    await loadAssets();
    setUploading(false);
  };

  const downloadBatchLinks = () => {
    const blob = new Blob([batchUrls.join("\n") + "\n"], { type: "text/plain" });
    const href = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = href;
    a.download = "links.txt";
    a.click();
    URL.revokeObjectURL(href);
  };

  const handleDelete = async (asset: SerializedMediaAsset) => {
    const res = await fetch(`/api/media/${encodeURIComponent(asset.id)}`, { method: "DELETE" });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      onBanner({ kind: "err", text: data.error || "Failed to delete asset." });
      return;
    }
    onBanner({ kind: "ok", text: `Deleted ${asset.filename} from Backblaze B2 & D1.` });
    await loadAssets();
  };

  const copyText = async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      onBanner({ kind: "ok", text: `Copied ${label}: ${value}` });
    } catch {
      onBanner({ kind: "err", text: "Clipboard copy not permitted in this browser context." });
    }
  };

  const filtered = assets.filter((a) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      a.filename.toLowerCase().includes(q) ||
      a.object_key.toLowerCase().includes(q) ||
      (a.chapter_code || "").toLowerCase().includes(q)
    );
  });

  return (
    <div className="grid-2" style={{ alignItems: "start" }}>
      <form onSubmit={handleUpload} className="card">
        <h3 style={{ marginTop: 0 }}>Upload Media / Binary to Backblaze B2</h3>
        {!b2Configured && (
          <div className="notice notice--err" style={{ marginBottom: "1rem" }}>
            <code>B2_ENDPOINT</code>, <code>B2_BUCKET</code>, <code>B2_KEY_ID</code>, or{" "}
            <code>B2_APP_KEY</code> is missing in this environment.
          </div>
        )}
        <p style={{ fontSize: "0.86rem" }}>
          Public images are cached at Cloudflare Edge (<strong>\$0 Bandwidth Alliance egress</strong>).
          Private TLM files stay locked behind GeoHive RBAC &amp; event pass verification.
        </p>

        <div className="field">
          <label htmlFor="media-file-input">Select Files (Image, PDF, Video, CSV, ZIP)</label>
          <input
            id="media-file-input"
            type="file"
            multiple
            required
            onChange={(e) => setSelectedFiles(Array.from(e.target.files ?? []))}
          />
          {selectedFiles.length > 1 && (
            <small>{selectedFiles.length} files selected; they upload one after another.</small>
          )}
        </div>

        <div className="grid-2">
          <div className="field">
            <label htmlFor="media-vis">Storage Scope</label>
            <select
              id="media-vis"
              value={visibility}
              onChange={(e) => setVisibility(e.target.value as "public" | "tlm")}
            >
              <option value="public">Public (Edge-Cached /api/media/public/...)</option>
              <option value="tlm">Private TLM Vault (b2:// gated)</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="media-chap">Chapter Scope (ISO-2)</label>
            <input
              id="media-chap"
              value={canChooseChapter ? chapterCode : user.chapterCode || ""}
              disabled={!canChooseChapter}
              onChange={(e) => setChapterCode(e.target.value)}
              placeholder={canChooseChapter ? "global or in, ca..." : user.chapterCode || ""}
            />
          </div>
        </div>

        <div className="grid-2" style={{ alignItems: "center", marginBottom: "1rem" }}>
          <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.86rem" }}>
            <input
              type="checkbox"
              checked={convertWebp}
              onChange={(e) => setConvertWebp(e.target.checked)}
            />
            Optimize JPEG/PNG → WebP in browser
          </label>
          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="media-maxw">Max Image Width</label>
            <select
              id="media-maxw"
              value={maxWidth}
              disabled={!convertWebp}
              onChange={(e) => setMaxWidth(Number(e.target.value))}
            >
              <option value={1600}>1600 px (Banners)</option>
              <option value={960}>960 px (Inline)</option>
              <option value={0}>Original Size</option>
            </select>
          </div>
        </div>

        <button
          type="submit"
          disabled={selectedFiles.length === 0 || uploading || !b2Configured}
          className="btn btn-primary"
        >
          {uploading
            ? progress && progress.total > 1
              ? `Uploading ${progress.done + 1} of ${progress.total}...`
              : "Uploading to B2..."
            : selectedFiles.length > 1
              ? `Upload ${selectedFiles.length} Files`
              : "Upload File"}
        </button>

        {(batchUrls.length > 0 || batchFailures.length > 0) && (
          <div style={{ marginTop: "1rem" }}>
            {batchUrls.length > 0 && (
              <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap", alignItems: "center" }}>
                <span style={{ fontSize: "0.86rem" }}>Last upload: {batchUrls.length} public URLs</span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => copyText(`${batchUrls.length} URLs`, batchUrls.join("\n"))}
                >
                  Copy all URLs
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={downloadBatchLinks}>
                  Download links.txt
                </button>
              </div>
            )}
            {batchFailures.length > 0 && (
              <div className="notice notice--err" style={{ marginTop: "0.6rem", fontSize: "0.8rem" }}>
                {batchFailures.length} failed:
                <ul style={{ margin: "0.3rem 0 0", paddingLeft: "1.2rem" }}>
                  {batchFailures.map((f) => (
                    <li key={f}>{f}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </form>

      <div className="card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", flexWrap: "wrap", marginBottom: "0.9rem" }}>
          <h3 style={{ margin: 0 }}>B2 Media Library ({filtered.length})</h3>
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
            <select
              aria-label="Filter visibility"
              value={visibilityFilter}
              onChange={(e) => setVisibilityFilter(e.target.value as "all" | "public" | "tlm")}
              style={{ width: "auto" }}
            >
              <option value="all">All</option>
              <option value="public">Public</option>
              <option value="tlm">Private TLM</option>
            </select>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter filename or key..."
              style={{ width: "175px" }}
            />
          </div>
        </div>

        {filtered.length === 0 ? (
          <p style={{ fontSize: "0.9rem" }}>No stored media assets yet.</p>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
            {filtered.map((asset) => (
              <div
                key={asset.id}
                style={{
                  border: "1px solid var(--line)",
                  padding: "0.75rem",
                  background: "var(--stone)",
                  display: "flex",
                  justifyContent: "space-between",
                  gap: "0.75rem",
                  flexWrap: "wrap",
                  alignItems: "center",
                }}
              >
                <div style={{ display: "flex", gap: "0.75rem", alignItems: "center", minWidth: "220px", flex: 1 }}>
                  {asset.visibility === "public" && asset.content_type.startsWith("image/") && asset.publicUrl && (
                    <img
                      src={asset.publicUrl}
                      alt={asset.filename}
                      style={{ width: "56px", height: "56px", objectFit: "cover", border: "1px solid var(--line)" }}
                    />
                  )}
                  <div>
                    <strong style={{ display: "block", fontSize: "0.92rem" }}>{asset.filename}</strong>
                    <div className="mono" style={{ fontSize: "0.75rem", color: "var(--ink-soft)" }}>
                      {asset.visibility.toUpperCase()} · {formatBytes(asset.bytes)} · {asset.content_type}
                      {asset.chapter_code ? ` · ${asset.chapter_code.toUpperCase()}` : ""}
                    </div>
                  </div>
                </div>
                <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
                  {asset.publicUrl && (
                    <>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => copyText("Public URL", asset.publicUrl!)}
                      >
                        Copy URL
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => copyText("Markdown", `![${asset.filename}](${asset.publicUrl!})`)}
                      >
                        Copy MD
                      </button>
                    </>
                  )}
                  {asset.visibility === "tlm" && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => copyText("B2 TLM URI", asset.b2Uri)}
                    >
                      Copy b2://
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => handleDelete(asset)}
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
