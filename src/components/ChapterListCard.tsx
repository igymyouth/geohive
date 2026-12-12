import { chapterFlagUrl } from "../lib/members";
import type { ChapterRecord } from "../lib/types";

interface Props {
  chapters: Array<ChapterRecord & { member_count: number }>;
  isCoreAdmin: boolean;
  selectedCode: string;
  setSelectedCode: (v: string) => void;
  chCode: string;
  setChCode: (v: string) => void;
  chName: string;
  setChName: (v: string) => void;
  chFlag: string;
  setChFlag: (v: string) => void;
  chLat: string;
  setChLat: (v: string) => void;
  chLng: string;
  setChLng: (v: string) => void;
  onCreateChapter: (e: React.SyntheticEvent<HTMLFormElement>) => void;
}

export default function ChapterListCard(props: Props) {
  const {
    chapters, isCoreAdmin, selectedCode, setSelectedCode,
    chCode, setChCode, chName, setChName, chFlag, setChFlag, chLat, setChLat, chLng, setChLng,
    onCreateChapter,
  } = props;

  return (
          <div className="card">
            <h3 style={{ marginTop: 0 }}>Chapters ({chapters.length})</h3>
            <div className="table-wrap" style={{ maxHeight: "480px", overflowY: "auto" }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Chapter</th>
                    <th>Members</th>
                    <th>Select</th>
                  </tr>
                </thead>
                <tbody>
                  {chapters.map((c) => {
                    const flagImg = chapterFlagUrl(c.code);
                    return (
                      <tr key={c.code}>
                        <td>
                          <div style={{ display: "inline-flex", alignItems: "center", gap: "0.45rem", flexWrap: "wrap" }}>
                            {flagImg && (
                              <img
                                src={flagImg}
                                alt=""
                                width={22}
                                height={16}
                                loading="lazy"
                                className="chapter-flag-img"
                              />
                            )}
                            <strong>{c.name}</strong>{" "}
                            <span className="mono tag">{c.code.toUpperCase()}</span>
                          </div>
                          {c.lat !== null && c.lng !== null && (
                            <div className="mono" style={{ fontSize: "0.72rem", color: "var(--ink-soft)" }}>
                              {c.lat.toFixed(2)}, {c.lng.toFixed(2)}
                            </div>
                          )}
                        </td>
                        <td className="mono">{c.member_count}</td>
                        <td>
                          <button
                            type="button"
                            onClick={() => setSelectedCode(c.code)}
                            className={`btn btn-sm ${selectedCode === c.code ? "btn-primary" : "btn-ghost"}`}
                          >
                            Custom HTML
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {isCoreAdmin && (
              <form onSubmit={onCreateChapter} className="card" style={{ marginTop: "1rem", background: "var(--stone)" }}>
                <h4 style={{ marginTop: 0 }}>Add New Chapter</h4>
                <div className="grid-3">
                  <div className="field">
                    <label htmlFor="ch-code">ISO-2 *</label>
                    <input id="ch-code" required maxLength={2} value={chCode} onChange={(e) => setChCode(e.target.value)} placeholder="in" />
                  </div>
                  <div className="field">
                    <label htmlFor="ch-name">Country *</label>
                    <input id="ch-name" required value={chName} onChange={(e) => setChName(e.target.value)} placeholder="India" />
                  </div>
                  <div className="field">
                    <label htmlFor="ch-flag">Flag Override (optional)</label>
                    <input id="ch-flag" value={chFlag} onChange={(e) => setChFlag(e.target.value)} placeholder="SVG auto-resolved by ISO-2" />
                  </div>
                </div>
                <div className="grid-2">
                  <div className="field">
                    <label htmlFor="ch-lat">Latitude</label>
                    <input id="ch-lat" value={chLat} onChange={(e) => setChLat(e.target.value)} placeholder="20.5937" />
                  </div>
                  <div className="field">
                    <label htmlFor="ch-lng">Longitude</label>
                    <input id="ch-lng" value={chLng} onChange={(e) => setChLng(e.target.value)} placeholder="78.9629" />
                  </div>
                </div>
                <button type="submit" className="btn btn-primary btn-sm">
                  Add Chapter
                </button>
              </form>
            )}
          </div>
  );
}
