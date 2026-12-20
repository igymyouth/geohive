import { splitStory, storyImageLayouts, type PlanImage } from "../lib/outreach-story";

// How an outreach story will look on i-gymyouth.org/events/outreach once it is
// published. Mirrors the public site's story layout (igymweb
// src/pages/events/outreach.astro): kicker, title, byline, cover photo,
// summary + paragraphs beside a facts box, then the photo galleries.

interface Props {
  title: string;
  startsOn: string;
  place: string;
  audience: string;
  team: string;
  actualReach: number;
  reportMd: string;
  images: PlanImage[];
  leaderName: string | null;
  chapterCode: string;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
function longDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : iso;
}

export default function OutreachStoryPreview(p: Props) {
  const { summary, paragraphs } = splitStory(p.reportMd);
  const layouts = storyImageLayouts(p.images);
  const lead = layouts.filter((i) => i.layout === "lead");
  const wide = layouts.filter((i) => i.layout === "wide");
  const more = layouts.filter((i) => i.layout === "more");
  const facts: Array<[string, string]> = [];
  if (p.place) facts.push(["Where", p.place]);
  facts.push(["When", longDate(p.startsOn)]);
  if (p.audience) facts.push(["Audience", p.audience]);
  if (p.actualReach > 0) facts.push(["People reached", String(p.actualReach)]);
  if (p.team) facts.push(["Team", p.team]);

  return (
    <div className="pv-frame" aria-label="Preview of the public outreach story">
      <div className="pv-bar">
        <span className="pv-dots" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <span className="pv-url">i-gymyouth.org/events/outreach</span>
        <span className="pv-tag">Preview</span>
      </div>
      <article className="pv-story">
        <header className="pv-head">
          <p className="pv-kicker">
            {longDate(p.startsOn)} · {p.chapterCode.toUpperCase()} Chapter
          </p>
          <h2>{p.title || "Untitled outreach"}</h2>
          {p.leaderName && (
            <p className="pv-byline">
              An I-GYM outreach led by <strong>Youth Leader {p.leaderName}</strong>
            </p>
          )}
        </header>

        {lead.map((img) => (
          <figure key={img.url} className="pv-lead">
            <img src={img.url} alt={img.alt || p.title} />
            {img.caption && <figcaption>{img.caption}</figcaption>}
          </figure>
        ))}

        <div className="pv-body">
          <div className="pv-text">
            {summary ? <p className="pv-lede">{summary}</p> : <p className="pv-empty">Your summary appears here.</p>}
            {paragraphs.map((para, i) => (
              <p key={i}>{para}</p>
            ))}
          </div>
          <dl className="pv-facts">
            {facts.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        </div>

        {wide.length > 0 && (
          <div className="pv-gallery">
            {wide.map((img) => (
              <figure key={img.url}>
                <img src={img.url} alt={img.alt || p.title} />
                {img.caption && <figcaption>{img.caption}</figcaption>}
              </figure>
            ))}
          </div>
        )}
        {more.length > 0 && (
          <details className="pv-more">
            <summary>
              View all photos <span>({p.images.length})</span>
            </summary>
            <div className="pv-gallery pv-gallery--more">
              {more.map((img) => (
                <figure key={img.url}>
                  <img src={img.url} alt={img.alt || p.title} />
                  {img.caption && <figcaption>{img.caption}</figcaption>}
                </figure>
              ))}
            </div>
          </details>
        )}
        {p.images.length === 0 && <p className="pv-empty">Photos you add appear here.</p>}
      </article>
    </div>
  );
}
