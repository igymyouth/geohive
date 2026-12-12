import { parseJsonArraySafe, type OutreachImage } from "../lib/cms";
import type { OutreachItemRecord, PastEventRecord, SessionUser } from "../lib/types";
import ShortlinkQrButton from "./ShortlinkQrButton";

interface Props {
  user: SessionUser;
  isCoreAdmin: boolean;
  outreach: OutreachItemRecord[];
  pastEvents: PastEventRecord[];
  onNewEntry: () => void;
  onSelectOutreach: (o: OutreachItemRecord) => void;
  onSelectPastEvent: (p: PastEventRecord) => void;
  onDelete: (kind: "outreach" | "past_event", id: string, title: string) => void;
  onBanner: (b: { kind: "ok" | "err"; text: string }) => void;
}

export default function CmsEventListCard(props: Props) {
  const {
    user, isCoreAdmin, outreach, pastEvents,
    onNewEntry, onSelectOutreach, onSelectPastEvent, onDelete, onBanner,
  } = props;

  return (
      <div className="card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", marginBottom: "0.6rem" }}>
          <h3 style={{ margin: 0 }}>
            CMS: Outreach ({outreach.length}) &amp; Past Events ({pastEvents.length})
          </h3>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onNewEntry}>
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
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onSelectOutreach(o)}>
                            Edit
                          </button>
                        )}
                        {isCoreAdmin && (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => onDelete("outreach", o.id, o.title)}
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
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => onSelectPastEvent(p)}>
                          Edit
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => onDelete("past_event", p.id, p.title)}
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
  );
}
