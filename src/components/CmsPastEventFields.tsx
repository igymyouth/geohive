import type { CmsFact } from "../lib/cms";
import CmsFactsEditor from "./CmsFactsEditor";

type Setter<T> = React.Dispatch<React.SetStateAction<T>>;

interface Props {
  cmsSubtitle: string;
  setCmsSubtitle: Setter<string>;
  cmsDatesLabel: string;
  setCmsDatesLabel: Setter<string>;
  cmsVenue: string;
  setCmsVenue: Setter<string>;
  cmsLocation: string;
  setCmsLocation: Setter<string>;
  cmsFacts: CmsFact[];
  setCmsFacts: Setter<CmsFact[]>;
  cmsBodyMd: string;
  setCmsBodyMd: Setter<string>;
  cmsAimsText: string;
  setCmsAimsText: Setter<string>;
  cmsVision: string;
  setCmsVision: Setter<string>;
  cmsSectionsJson: string;
  setCmsSectionsJson: Setter<string>;
}

export default function CmsPastEventFields(props: Props) {
  const {
    cmsSubtitle, setCmsSubtitle, cmsDatesLabel, setCmsDatesLabel, cmsVenue, setCmsVenue,
    cmsLocation, setCmsLocation, cmsFacts, setCmsFacts, cmsBodyMd, setCmsBodyMd,
    cmsAimsText, setCmsAimsText, cmsVision, setCmsVision, cmsSectionsJson, setCmsSectionsJson,
  } = props;

  return (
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

            <CmsFactsEditor facts={cmsFacts} setFacts={setCmsFacts} labelPlaceholder="Label" />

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
  );
}
