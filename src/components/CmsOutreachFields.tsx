import type { CmsFact, OutreachImage, OutreachImageLayout, OutreachStep } from "../lib/cms";
import CmsFactsEditor from "./CmsFactsEditor";

type Setter<T> = React.Dispatch<React.SetStateAction<T>>;

interface Props {
  cmsKicker: string;
  setCmsKicker: Setter<string>;
  cmsEventUrl: string;
  setCmsEventUrl: Setter<string>;
  cmsBylineText: string;
  setCmsBylineText: Setter<string>;
  cmsBylineName: string;
  setCmsBylineName: Setter<string>;
  cmsSortOrder: string;
  setCmsSortOrder: Setter<string>;
  cmsLede: string;
  setCmsLede: Setter<string>;
  cmsBodyMd: string;
  setCmsBodyMd: Setter<string>;
  cmsSteps: OutreachStep[];
  setCmsSteps: Setter<OutreachStep[]>;
  cmsFacts: CmsFact[];
  setCmsFacts: Setter<CmsFact[]>;
  cmsImages: OutreachImage[];
  setCmsImages: Setter<OutreachImage[]>;
  cmsAcksText: string;
  setCmsAcksText: Setter<string>;
  cmsAfterword: string;
  setCmsAfterword: Setter<string>;
  cmsClosing: string;
  setCmsClosing: Setter<string>;
}

export default function CmsOutreachFields(props: Props) {
  const {
    cmsKicker, setCmsKicker, cmsEventUrl, setCmsEventUrl, cmsBylineText, setCmsBylineText,
    cmsBylineName, setCmsBylineName, cmsSortOrder, setCmsSortOrder, cmsLede, setCmsLede,
    cmsBodyMd, setCmsBodyMd, cmsSteps, setCmsSteps, cmsFacts, setCmsFacts,
    cmsImages, setCmsImages, cmsAcksText, setCmsAcksText, cmsAfterword, setCmsAfterword,
    cmsClosing, setCmsClosing,
  } = props;

  return (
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

            <CmsFactsEditor facts={cmsFacts} setFacts={setCmsFacts} labelPlaceholder="Label (e.g. Venue)" />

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
  );
}
