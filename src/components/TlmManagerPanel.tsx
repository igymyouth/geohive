import { useCallback, useEffect, useState } from "react";
import AddPanel from "./AddPanel";
import { uploadGeoHiveMedia } from "../lib/client-media";
import { isCoreAdmin as checkCoreAdmin } from "../lib/rbac";
import type {
  EventRecord,
  SessionUser,
  TlmCollectionRecord,
  TlmGrantRecord,
  TlmItemRecord,
} from "../lib/types";
import ShortlinkQrButton from "./ShortlinkQrButton";

interface Props {
  user: SessionUser;
  events: EventRecord[];
  onBanner: (b: { kind: "ok" | "err"; text: string }) => void;
}

export default function TlmManagerPanel({ user, events, onBanner }: Props) {
  const isCoreAdmin = checkCoreAdmin(user);
  const [collections, setCollections] = useState<TlmCollectionRecord[]>([]);
  const [activeCol, setActiveCol] = useState<TlmCollectionRecord | null>(null);
  const [items, setItems] = useState<TlmItemRecord[]>([]);
  const [grants, setGrants] = useState<TlmGrantRecord[]>([]);

  // New collection
  const [colTitle, setColTitle] = useState("");
  const [colVis, setColVis] = useState<TlmCollectionRecord["visibility"]>("members");
  const [colChapter, setColChapter] = useState(user.chapterCode || "");
  const [colEventId, setColEventId] = useState("");
  const [colSummary, setColSummary] = useState("");
  const [colPublished, setColPublished] = useState(true);

  // New item
  const [itemTitle, setItemTitle] = useState("");
  const [itemType, setItemType] = useState<TlmItemRecord["item_type"]>("markdown");
  const [itemContent, setItemContent] = useState("");
  const [itemUrl, setItemUrl] = useState("");
  const [itemQuizJson, setItemQuizJson] = useState(
    '[{"prompt":"Which rock type cools from magma?","options":["Igneous","Sedimentary","Metamorphic"],"correctIndex":0}]',
  );
  const [itemReleaseAt, setItemReleaseAt] = useState("");
  const [uploadingTlmFile, setUploadingTlmFile] = useState(false);

  // New grant
  const [grantType, setGrantType] = useState<TlmGrantRecord["subject_type"]>("event");
  const [grantValue, setGrantValue] = useState("");
  const [grantMinStatus, setGrantMinStatus] = useState<TlmGrantRecord["min_reg_status"]>("confirmed");

  const loadCollections = useCallback(async () => {
    const res = await fetch("/api/tlm/collections");
    if (res.ok) {
      const data = (await res.json()) as { collections: TlmCollectionRecord[] };
      setCollections(data.collections || []);
    }
  }, []);

  const loadCollectionDetail = useCallback(async (id: string) => {
    const res = await fetch(`/api/tlm/collections?id=${encodeURIComponent(id)}`);
    if (res.ok) {
      const data = (await res.json()) as {
        collection: TlmCollectionRecord;
        items: TlmItemRecord[];
        grants: TlmGrantRecord[];
      };
      setActiveCol(data.collection);
      setItems(data.items || []);
      setGrants(data.grants || []);
    }
  }, []);

  useEffect(() => {
    loadCollections();
  }, [loadCollections]);

  const handleCreateCollection = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    const res = await fetch("/api/tlm/collections", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: colTitle,
        visibility: colVis,
        chapterCode: isCoreAdmin ? colChapter || null : user.chapterCode,
        eventId: colEventId || null,
        summary: colSummary,
        published: colPublished,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string; collection?: TlmCollectionRecord };
    if (!res.ok || !data.collection) {
      onBanner({ kind: "err", text: data.error || "Failed to create TLM module." });
      return;
    }
    setColTitle("");
    setColSummary("");
    onBanner({ kind: "ok", text: `Created TLM module "${data.collection.title}".` });
    await loadCollections();
    await loadCollectionDetail(data.collection.id);
  };

  const handleAddItem = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!activeCol) return;
    const res = await fetch("/api/tlm/collections", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        action: "upsert_item",
        collectionId: activeCol.id,
        item: {
          title: itemTitle,
          itemType,
          contentMd: itemContent,
          resourceUrl: itemUrl,
          quizJson: itemType === "quiz" ? itemQuizJson : "[]",
          releaseAt: itemReleaseAt || null,
          sortOrder: items.length,
        },
      }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      onBanner({ kind: "err", text: data.error || "Failed to add material." });
      return;
    }
    setItemTitle("");
    setItemContent("");
    setItemUrl("");
    onBanner({ kind: "ok", text: "Material added to module." });
    await loadCollectionDetail(activeCol.id);
  };

  const handleAddGrant = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!activeCol) return;
    const res = await fetch("/api/tlm/collections", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        action: "add_grant",
        collectionId: activeCol.id,
        grant: {
          subjectType: grantType,
          subjectValue: grantValue,
          minRegStatus: grantMinStatus,
        },
      }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      onBanner({ kind: "err", text: data.error || "Failed to add grant." });
      return;
    }
    setGrantValue("");
    onBanner({ kind: "ok", text: "Access rule added." });
    await loadCollectionDetail(activeCol.id);
  };

  const createFields = (
    <>
        <div className="field">
          <label htmlFor="tlm-title">Title *</label>
          <input
            id="tlm-title"
            required
            value={colTitle}
            onChange={(e) => setColTitle(e.target.value)}
            placeholder="e.g. Field Stratigraphy & Core Logging Pack"
          />
        </div>
        <div className="grid-2">
          <div className="field">
            <label htmlFor="tlm-vis">Base Visibility</label>
            <select
              id="tlm-vis"
              value={colVis}
              onChange={(e) => setColVis(e.target.value as TlmCollectionRecord["visibility"])}
            >
              <option value="public">Public (Everyone)</option>
              <option value="members">GeoHive Members</option>
              <option value="chapter">Specific Chapter Members</option>
              <option value="event_participants">Event Participants (via Pass)</option>
              <option value="private">Private (Explicit Grants Only)</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="tlm-chap">Chapter ISO-2 (optional)</label>
            <input
              id="tlm-chap"
              disabled={!isCoreAdmin}
              value={isCoreAdmin ? colChapter : user.chapterCode || ""}
              onChange={(e) => setColChapter(e.target.value)}
              placeholder="in, ca..."
            />
          </div>
        </div>
        <div className="field">
          <label htmlFor="tlm-ev">Attach to Event (optional)</label>
          <select
            id="tlm-ev"
            value={colEventId}
            onChange={(e) => setColEventId(e.target.value)}
          >
            <option value="">-- None --</option>
            {events.map((ev) => (
              <option key={ev.id} value={ev.id}>
                {ev.title} ({ev.id})
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="tlm-sum">Summary</label>
          <textarea
            id="tlm-sum"
            value={colSummary}
            onChange={(e) => setColSummary(e.target.value)}
          />
        </div>
        <label style={{ display: "flex", alignItems: "center", gap: "0.45rem", marginBottom: "1rem" }}>
          <input
            type="checkbox"
            checked={colPublished}
            onChange={(e) => setColPublished(e.target.checked)}
          />
          Published
        </label>
        <button type="submit" className="btn btn-primary">Create module</button>
    </>
  );

  return (
    <div className="panel-stack">
      <AddPanel label="+ New learning module">
      <form onSubmit={handleCreateCollection} className="card">
        <h3 style={{ marginTop: 0 }}>New learning module</h3>
        {createFields}
      </form>
      </AddPanel>
      <div className="card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "1rem" }}>
          <h3 style={{ margin: 0 }}>Learning modules ({collections.length})</h3>
          <a href="/learn" className="btn btn-ghost btn-sm">Open /learn</a>
        </div>

        <div className="table-wrap" style={{ marginBottom: "1.25rem" }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Module</th>
                <th>Scope</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {collections.length === 0 ? (
                <tr>
                  <td colSpan={3}>No TLM modules yet.</td>
                </tr>
              ) : (
                collections.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <strong>{c.title}</strong>
                      <div className="mono" style={{ fontSize: "0.76rem" }}>
                        {c.published ? "published" : "draft"} · {c.visibility}
                      </div>
                    </td>
                    <td className="mono" style={{ fontSize: "0.78rem" }}>
                      {c.chapter_code?.toUpperCase() || "GLOBAL"}
                      {c.event_id ? ` · ${c.event_id}` : ""}
                    </td>
                    <td>
                      <button
                        type="button"
                        onClick={() => loadCollectionDetail(c.id)}
                        className={`btn btn-sm ${activeCol?.id === c.id ? "btn-primary" : "btn-ghost"}`}
                      >
                        Manage
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {activeCol && (
          <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
            <div className="card" style={{ background: "var(--stone)" }}>
              <h4 style={{ marginTop: 0 }}>Items in &ldquo;{activeCol.title}&rdquo; ({items.length})</h4>
              <ul style={{ paddingLeft: "1.2rem", marginBottom: "1rem" }}>
                {items.map((it) => (
                  <li key={it.id} style={{ marginBottom: "0.35rem" }}>
                    <strong>{it.title}</strong> <span className="tag">{it.item_type}</span>{" "}
                    {it.resource_url && (
                      <ShortlinkQrButton
                        title={it.title}
                        url={it.resource_url}
                        chapterCode={activeCol.chapter_code}
                        onBanner={onBanner}
                      />
                    )}{" "}
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={async () => {
                        await fetch("/api/tlm/collections", {
                          method: "PATCH",
                          headers: { "content-type": "application/json" },
                          body: JSON.stringify({
                            action: "delete_item",
                            collectionId: activeCol.id,
                            itemId: it.id,
                          }),
                        });
                        await loadCollectionDetail(activeCol.id);
                      }}
                    >
                      Delete
                    </button>
                  </li>
                ))}
              </ul>

              <form onSubmit={handleAddItem}>
                <div className="grid-2">
                  <div className="field">
                    <label htmlFor="tlm-it-title">Item Title *</label>
                    <input
                      id="tlm-it-title"
                      required
                      value={itemTitle}
                      onChange={(e) => setItemTitle(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="tlm-it-type">Type</label>
                    <select
                      id="tlm-it-type"
                      value={itemType}
                      onChange={(e) => setItemType(e.target.value as TlmItemRecord["item_type"])}
                    >
                      <option value="markdown">Markdown Lesson</option>
                      <option value="link">External Resource Link</option>
                      <option value="file">File / Dataset URL</option>
                      <option value="video">Video</option>
                      <option value="quiz">Auto-Graded Quiz</option>
                    </select>
                  </div>
                </div>
                <div className="field">
                  <label htmlFor="tlm-it-md">Content (Markdown)</label>
                  <textarea
                    id="tlm-it-md"
                    value={itemContent}
                    onChange={(e) => setItemContent(e.target.value)}
                  />
                </div>
                <div className="grid-2">
                  <div className="field">
                    <label htmlFor="tlm-it-url">Resource URL or b2:// key (link/file/video)</label>
                    <input
                      id="tlm-it-url"
                      value={itemUrl}
                      onChange={(e) => setItemUrl(e.target.value)}
                      placeholder="https://... or b2://tlm/..."
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="tlm-it-rel">Drip Release At (optional ISO)</label>
                    <input
                      id="tlm-it-rel"
                      value={itemReleaseAt}
                      onChange={(e) => setItemReleaseAt(e.target.value)}
                      placeholder="2026-12-20T14:00:00Z"
                    />
                  </div>
                </div>
                {(itemType === "file" || itemType === "video") && (
                  <div className="field">
                    <label htmlFor="tlm-it-upload">Upload Private File / Video to Backblaze B2</label>
                    <input
                      id="tlm-it-upload"
                      type="file"
                      disabled={uploadingTlmFile}
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file || !activeCol) return;
                        setUploadingTlmFile(true);
                        try {
                          const { asset } = await uploadGeoHiveMedia({
                            file,
                            visibility: "tlm",
                            chapterCode: activeCol.chapter_code,
                            collectionSlug: activeCol.slug,
                            convertWebp: false,
                          });
                          setItemUrl(asset.b2Uri);
                          onBanner({ kind: "ok", text: `Attached private B2 file: ${asset.filename}` });
                        } catch (err) {
                          onBanner({
                            kind: "err",
                            text: err instanceof Error ? err.message : "Failed to upload TLM binary.",
                          });
                        } finally {
                          setUploadingTlmFile(false);
                        }
                      }}
                    />
                  </div>
                )}
                {itemType === "quiz" && (
                  <div className="field">
                    <label htmlFor="tlm-it-quiz">Quiz JSON</label>
                    <textarea
                      id="tlm-it-quiz"
                      className="mono"
                      style={{ fontSize: "0.8rem" }}
                      value={itemQuizJson}
                      onChange={(e) => setItemQuizJson(e.target.value)}
                    />
                  </div>
                )}
                <button type="submit" className="btn btn-primary btn-sm">Add Material</button>
              </form>
            </div>

            <div className="card" style={{ background: "var(--stone)" }}>
              <h4 style={{ marginTop: 0 }}>Who can open this ({grants.length})</h4>
              <ul style={{ paddingLeft: "1.2rem" }}>
                {grants.map((g) => (
                  <li key={g.id} className="mono" style={{ fontSize: "0.8rem", marginBottom: "0.3rem" }}>
                    {g.subject_type}: {g.subject_value} ({g.min_reg_status}){" "}
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={async () => {
                        await fetch("/api/tlm/collections", {
                          method: "PATCH",
                          headers: { "content-type": "application/json" },
                          body: JSON.stringify({
                            action: "delete_grant",
                            collectionId: activeCol.id,
                            grantId: g.id,
                          }),
                        });
                        await loadCollectionDetail(activeCol.id);
                      }}
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
              <form onSubmit={handleAddGrant}>
                <div className="grid-3">
                  <div className="field">
                    <label htmlFor="gr-type">Subject Type</label>
                    <select
                      id="gr-type"
                      value={grantType}
                      onChange={(e) => setGrantType(e.target.value as TlmGrantRecord["subject_type"])}
                    >
                      <option value="event">Event ID</option>
                      <option value="chapter">Chapter ISO-2</option>
                      <option value="role">Role</option>
                      <option value="user">User ID</option>
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="gr-val">Subject Value *</label>
                    <input
                      id="gr-val"
                      required
                      value={grantValue}
                      onChange={(e) => setGrantValue(e.target.value)}
                      placeholder="evt_... or in or member"
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="gr-min">Event Reg Req</label>
                    <select
                      id="gr-min"
                      value={grantMinStatus}
                      onChange={(e) => setGrantMinStatus(e.target.value as TlmGrantRecord["min_reg_status"])}
                    >
                      <option value="confirmed">Confirmed</option>
                      <option value="checked_in">Checked-In Only</option>
                      <option value="all_active">All Active</option>
                    </select>
                  </div>
                </div>
                <button type="submit" className="btn btn-primary btn-sm">Add access rule</button>
              </form>
            </div>
          </div>
        )}
      </div>

    </div>
  );
}
