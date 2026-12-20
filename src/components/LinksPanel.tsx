import { useCallback, useEffect, useState } from "react";
import AddPanel from "./AddPanel";
import { isCoreAdmin as checkCoreAdmin } from "../lib/rbac";
import type { GeoLinkKind, GeoLinkRecord, LinkProfileRecord, SessionUser } from "../lib/types";

interface Props {
  user: SessionUser;
  onBanner: (b: { kind: "ok" | "err"; text: string }) => void;
}

const GEOLINKS_ORIGIN = "https://links.i-gymyouth.org";

export default function LinksPanel({ user, onBanner }: Props) {
  const isAdmin = checkCoreAdmin(user);
  const [links, setLinks] = useState<GeoLinkRecord[]>([]);
  const [profiles, setProfiles] = useState<LinkProfileRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [subTab, setSubTab] = useState<"links" | "profiles">("links");

  // Link editor state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [kind, setKind] = useState<GeoLinkKind>("bio");
  const [profileHandle, setProfileHandle] = useState(isAdmin ? "global" : user.chapterCode || "global");
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [shortSlug, setShortSlug] = useState("");
  const [autoShortSlug, setAutoShortSlug] = useState(true);
  const [blogSlug, setBlogSlug] = useState("");
  const [summary, setSummary] = useState("");
  const [bodyMd, setBodyMd] = useState("");
  const [category, setCategory] = useState("Resources");
  const [tagsText, setTagsText] = useState("");
  const [badge, setBadge] = useState("");
  const [chapterCode, setChapterCode] = useState(user.chapterCode || "");
  const [sortOrder, setSortOrder] = useState("10");
  const [expiresAt, setExpiresAt] = useState("");
  const [isPinned, setIsPinned] = useState(false);
  const [published, setPublished] = useState(true);
  const [saving, setSaving] = useState(false);

  // QR Studio state
  const [qrLink, setQrLink] = useState<GeoLinkRecord | null>(null);
  const [qrTheme, setQrTheme] = useState<"survey" | "mono">("survey");

  // Profile editor state
  const [profHandle, setProfHandle] = useState(isAdmin ? "global" : user.chapterCode || "global");
  const [profName, setProfName] = useState("");
  const [profEyebrow, setProfEyebrow] = useState("I-GYM Field Links");
  const [profBio, setProfBio] = useState("");
  const [profLocation, setProfLocation] = useState("");
  const [profWebsite, setProfWebsite] = useState("https://i-gymyouth.org");

  const loadLinks = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/links");
      if (res.ok) {
        const data = (await res.json()) as {
          links: GeoLinkRecord[];
          profiles: LinkProfileRecord[];
        };
        setLinks(data.links || []);
        setProfiles(data.profiles || []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadLinks();
  }, [loadLinks]);

  function resetForm() {
    setEditingId(null);
    setKind("bio");
    setProfileHandle(isAdmin ? "global" : user.chapterCode || "global");
    setTitle("");
    setUrl("");
    setShortSlug("");
    setAutoShortSlug(true);
    setBlogSlug("");
    setSummary("");
    setBodyMd("");
    setCategory("Resources");
    setTagsText("");
    setBadge("");
    setChapterCode(user.chapterCode || "");
    setSortOrder("10");
    setExpiresAt("");
    setIsPinned(false);
    setPublished(true);
  }

  function startEdit(item: GeoLinkRecord) {
    setEditingId(item.id);
    setKind(item.kind);
    setProfileHandle(item.profile_handle);
    setTitle(item.title);
    setUrl(item.url);
    setShortSlug(item.short_slug || "");
    setAutoShortSlug(false);
    setBlogSlug(item.slug || "");
    setSummary(item.summary);
    setBodyMd(item.body_md);
    setCategory(item.category);
    try {
      const parsed = JSON.parse(item.tags_json || "[]");
      setTagsText(Array.isArray(parsed) ? parsed.join(", ") : "");
    } catch {
      setTagsText("");
    }
    setBadge(item.badge);
    setChapterCode(item.chapter_code || "");
    setSortOrder(String(item.sort_order));
    setExpiresAt(item.expires_at ? item.expires_at.slice(0, 16) : "");
    setIsPinned(Boolean(item.is_pinned));
    setPublished(Boolean(item.published));
    setSubTab("links");
  }

  function applyUtmPreset() {
    if (!url.trim()) return;
    try {
      const u = new URL(url.trim());
      if (!u.searchParams.has("utm_source")) u.searchParams.set("utm_source", "geolinks");
      if (!u.searchParams.has("utm_medium")) u.searchParams.set("utm_medium", kind);
      setUrl(u.toString());
    } catch {
      onBanner({ kind: "err", text: "Enter a full https:// URL before adding UTM parameters." });
    }
  }

  async function handleSaveLink(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        ...(editingId ? { id: editingId } : {}),
        kind,
        profileHandle,
        title,
        url,
        shortSlug: shortSlug.trim() || null,
        autoShortSlug: !editingId && autoShortSlug && !shortSlug.trim(),
        slug: blogSlug.trim() || null,
        summary,
        bodyMd,
        category,
        tags: tagsText,
        badge,
        chapterCode: chapterCode.trim() || null,
        sortOrder: Number(sortOrder) || 0,
        expiresAt: expiresAt.trim() || null,
        isPinned,
        published,
      };
      const res = await fetch("/api/links", {
        method: editingId ? "PATCH" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { error?: string; link?: GeoLinkRecord };
      if (!res.ok) {
        onBanner({ kind: "err", text: data.error || "Could not save link." });
        return;
      }
      onBanner({ kind: "ok", text: editingId ? "Link updated." : "Link created." });
      if (data.link) setQrLink(data.link);
      resetForm();
      await loadLinks();
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteLink(id: string) {
    if (!window.confirm("Delete this link and its shortlink?")) return;
    const res = await fetch(`/api/links?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    if (res.ok) {
      onBanner({ kind: "ok", text: "Link deleted." });
      if (qrLink?.id === id) setQrLink(null);
      await loadLinks();
    } else {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      onBanner({ kind: "err", text: data.error || "Delete failed." });
    }
  }

  async function handleSaveProfile(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/links/profiles", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          handle: profHandle,
          displayName: profName,
          eyebrow: profEyebrow,
          bio: profBio,
          locationLabel: profLocation,
          chapterCode: isAdmin ? (profHandle === "global" ? null : profHandle) : user.chapterCode,
          websiteUrl: profWebsite,
          published: true,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        onBanner({ kind: "err", text: data.error || "Could not save profile." });
        return;
      }
      onBanner({ kind: "ok", text: `Saved profile /c/${profHandle}.` });
      await loadLinks();
    } finally {
      setSaving(false);
    }
  }

  async function downloadPngFromSvg(link: GeoLinkRecord) {
    const svgRes = await fetch(`/api/links/${encodeURIComponent(link.id)}/qr.svg?theme=${qrTheme}`);
    if (!svgRes.ok) return;
    const svgText = await svgRes.text();
    const blob = new Blob([svgText], { type: "image/svg+xml;charset=utf-8" });
    const blobUrl = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      const scale = 3;
      canvas.width = img.width * scale;
      canvas.height = img.height * scale;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const pngUrl = canvas.toDataURL("image/png");
        const a = document.createElement("a");
        a.href = pngUrl;
        a.download = `igym-${link.short_slug || link.id}-qr.png`;
        a.click();
      }
      URL.revokeObjectURL(blobUrl);
    };
    img.src = blobUrl;
  }

  return (
    <div style={{ display: "grid", gap: "1.5rem" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.75rem" }}>
        <div className="subtabs" role="group" aria-label="Short links sections">
          <button
            type="button"
            className={`btn btn-sm ${subTab === "links" ? "btn-primary" : "btn-ghost"}`}
            onClick={() => setSubTab("links")}
          >
            Links &amp; QR codes ({links.length})
          </button>
          <button
            type="button"
            className={`btn btn-sm ${subTab === "profiles" ? "btn-primary" : "btn-ghost"}`}
            onClick={() => setSubTab("profiles")}
          >
            Link pages ({profiles.length})
          </button>
        </div>

        <a href={GEOLINKS_ORIGIN} target="_blank" rel="noopener noreferrer" className="btn btn-ghost btn-sm">
          Open GeoLinks &#8599;
        </a>
      </div>

      {subTab === "links" ? (
        <div className="panel-stack">
          <AddPanel label="+ New link or short link" forceOpen={Boolean(editingId)} onClose={resetForm}>
          <form className="card" onSubmit={handleSaveLink}>
            <h3 style={{ marginBottom: "0.9rem" }}>{editingId ? "Edit link" : "New link"}</h3>

            <div className="grid-2">
              <div className="field">
                <label>Kind</label>
                <select value={kind} onChange={(e) => setKind(e.target.value as GeoLinkKind)}>
                  <option value="bio">Linktree Bio Card</option>
                  <option value="blog">Link Blog Dispatch</option>
                  <option value="shortlink">Shortlink Only</option>
                </select>
              </div>
              <div className="field">
                <label>Profile Board</label>
                <input
                  value={profileHandle}
                  onChange={(e) => setProfileHandle(e.target.value)}
                  placeholder="global, ca, in..."
                />
              </div>
            </div>

            <div className="field">
              <label>Title</label>
              <input value={title} onChange={(e) => setTitle(e.target.value)} required placeholder="e.g. Geological Sites of Canada" />
            </div>

            <div className="field">
              <label>Destination URL</label>
              <div style={{ display: "flex", gap: "0.45rem" }}>
                <input value={url} onChange={(e) => setUrl(e.target.value)} required placeholder="https://i-gymyouth.org/ca" />
                <button type="button" className="btn btn-ghost btn-sm" onClick={applyUtmPreset}>+UTM</button>
              </div>
            </div>

            <div className="grid-2">
              <div className="field">
                <label>Shortlink Slug (/s/...)</label>
                <input
                  value={shortSlug}
                  onChange={(e) => setShortSlug(e.target.value)}
                  placeholder="ca-atlas (blank = auto)"
                />
              </div>
              <div className="field">
                <label>Category / Section</label>
                <input value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Start Here, Resources..." />
              </div>
            </div>

            {!editingId && (
              <label style={{ display: "flex", alignItems: "center", gap: "0.5rem", marginBottom: "0.85rem", fontSize: "0.88rem" }}>
                <input
                  type="checkbox"
                  checked={autoShortSlug}
                  onChange={(e) => setAutoShortSlug(e.target.checked)}
                />
                Auto-generate 6-char shortlink if slug is blank
              </label>
            )}

            {kind === "blog" && (
              <>
                <div className="field">
                  <label>Blog Permalink Slug</label>
                  <input value={blogSlug} onChange={(e) => setBlogSlug(e.target.value)} placeholder="auto-from-title" />
                </div>
                <div className="field">
                  <label>Editorial Commentary (Markdown)</label>
                  <textarea value={bodyMd} onChange={(e) => setBodyMd(e.target.value)} placeholder="Why this resource matters..." />
                </div>
              </>
            )}

            <div className="field">
              <label>Summary</label>
              <input value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="Short 1-line description" />
            </div>

            <div className="grid-3">
              <div className="field">
                <label>Tags (comma)</label>
                <input value={tagsText} onChange={(e) => setTagsText(e.target.value)} placeholder="atlas, canada" />
              </div>
              <div className="field">
                <label>Badge</label>
                <input value={badge} onChange={(e) => setBadge(e.target.value)} placeholder="Apply, Atlas..." />
              </div>
              <div className="field">
                <label>Sort Order</label>
                <input type="number" value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} />
              </div>
            </div>

            <div className="grid-2">
              {isAdmin && (
                <div className="field">
                  <label>Chapter Scope (ISO-2)</label>
                  <input value={chapterCode} onChange={(e) => setChapterCode(e.target.value)} placeholder="global or ca, in..." />
                </div>
              )}
              <div className="field">
                <label>Expires At (Optional)</label>
                <input type="datetime-local" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} />
              </div>
            </div>

            <div style={{ display: "flex", gap: "1rem", marginBottom: "1rem", flexWrap: "wrap" }}>
              <label style={{ display: "flex", alignItems: "center", gap: "0.4rem", fontSize: "0.88rem" }}>
                <input type="checkbox" checked={isPinned} onChange={(e) => setIsPinned(e.target.checked)} />
                Pin to top
              </label>
              <label style={{ display: "flex", alignItems: "center", gap: "0.4rem", fontSize: "0.88rem" }}>
                <input type="checkbox" checked={published} onChange={(e) => setPublished(e.target.checked)} />
                Published
              </label>
            </div>

            <div style={{ display: "flex", gap: "0.5rem" }}>
              <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>
                {saving ? "Saving..." : editingId ? "Save Changes" : "Create Link"}
              </button>
              {editingId && (
                <button type="button" className="btn btn-ghost btn-sm" onClick={resetForm}>
                  Cancel Edit
                </button>
              )}
            </div>
          </form>
          </AddPanel>

          <div style={{ display: "grid", gap: "1rem" }}>
            {qrLink && (
              <div className="card">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", marginBottom: "0.75rem" }}>
                  <div>
                    <p className="eyebrow" style={{ marginBottom: "0.2rem" }}>QR Studio</p>
                    <h4 style={{ margin: 0 }}>{qrLink.title}</h4>
                  </div>
                  <select
                    value={qrTheme}
                    onChange={(e) => setQrTheme(e.target.value as "survey" | "mono")}
                    aria-label="QR Theme"
                  >
                    <option value="survey">Survey Sheet</option>
                    <option value="mono">Monochrome</option>
                  </select>
                </div>

                <div style={{ display: "flex", flexWrap: "wrap", gap: "1rem", alignItems: "center" }}>
                  <img
                    src={`/api/links/${encodeURIComponent(qrLink.id)}/qr.svg?theme=${qrTheme}`}
                    alt={`QR for ${qrLink.title}`}
                    width="180"
                    height="190"
                    style={{ border: "1px solid var(--line)" }}
                  />
                  <div style={{ display: "grid", gap: "0.5rem" }}>
                    <code style={{ fontSize: "0.8rem" }}>
                      {qrLink.short_slug ? `${GEOLINKS_ORIGIN}/s/${qrLink.short_slug}` : qrLink.url}
                    </code>
                    <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap" }}>
                      <a
                        href={`/api/links/${encodeURIComponent(qrLink.id)}/qr.svg?theme=${qrTheme}`}
                        download={`igym-${qrLink.short_slug || qrLink.id}-qr.svg`}
                        className="btn btn-primary btn-sm"
                      >
                        Download SVG
                      </a>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => void downloadPngFromSvg(qrLink)}
                      >
                        Download PNG
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            <div className="card">
              <h3 style={{ marginBottom: "0.75rem" }}>Links and short links</h3>
              {loading ? (
                <p>Loading links...</p>
              ) : links.length === 0 ? (
                <p>No links in GeoHive D1 yet. Create your first link or shortlink on the left.</p>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Title &amp; Target</th>
                        <th>Shortlink</th>
                        <th>Clicks</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {links.map((item) => (
                        <tr key={item.id}>
                          <td>
                            <strong>{item.title}</strong>
                            <div style={{ display: "flex", gap: "0.35rem", marginTop: "0.2rem", flexWrap: "wrap" }}>
                              <span className="tag">{item.kind}</span>
                              <span className="tag">/{item.profile_handle}</span>
                              {!item.published && <span className="tag tag--warn">draft</span>}
                            </div>
                          </td>
                          <td className="mono" style={{ fontSize: "0.78rem" }}>
                            {item.short_slug ? `/s/${item.short_slug}` : "—"}
                          </td>
                          <td className="mono">{item.click_count}</td>
                          <td>
                            <div style={{ display: "flex", gap: "0.35rem", flexWrap: "wrap" }}>
                              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setQrLink(item)}>
                                QR
                              </button>
                              <button type="button" className="btn btn-ghost btn-sm" onClick={() => startEdit(item)}>
                                Edit
                              </button>
                              <button type="button" className="btn btn-ghost btn-sm" onClick={() => void handleDeleteLink(item.id)}>
                                Del
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="panel-stack">
          <AddPanel label="+ New or edit a link page">
          <form className="card" onSubmit={handleSaveProfile}>
            <h3 style={{ marginBottom: "0.9rem" }}>Link page</h3>
            <div className="field">
              <label>Handle (global or ISO-2 e.g. ca, in)</label>
              <input value={profHandle} onChange={(e) => setProfHandle(e.target.value)} required />
            </div>
            <div className="field">
              <label>Display Name</label>
              <input value={profName} onChange={(e) => setProfName(e.target.value)} required placeholder="I-GYM Canada" />
            </div>
            <div className="field">
              <label>Eyebrow</label>
              <input value={profEyebrow} onChange={(e) => setProfEyebrow(e.target.value)} />
            </div>
            <div className="field">
              <label>Bio</label>
              <textarea value={profBio} onChange={(e) => setProfBio(e.target.value)} />
            </div>
            <div className="grid-2">
              <div className="field">
                <label>Location Label</label>
                <input value={profLocation} onChange={(e) => setProfLocation(e.target.value)} placeholder="Canada" />
              </div>
              <div className="field">
                <label>Website URL</label>
                <input value={profWebsite} onChange={(e) => setProfWebsite(e.target.value)} />
              </div>
            </div>
            <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>
              {saving ? "Saving..." : "Save link page"}
            </button>
          </form>
          </AddPanel>

          <div className="card">
            <h3 style={{ marginBottom: "0.75rem" }}>Link pages</h3>
            <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: "0.6rem" }}>
              {profiles.map((p) => (
                <li key={p.id} style={{ border: "1px solid var(--line)", padding: "0.75rem" }}>
                  <strong>{p.display_name}</strong>{" "}
                  <span className="tag">/c/{p.handle}</span>
                  <p style={{ margin: "0.35rem 0 0", fontSize: "0.86rem" }}>{p.bio}</p>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
