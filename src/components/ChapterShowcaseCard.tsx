import type { ChapterRecord } from "../lib/types";

interface Props {
  selectedChapterObj: (ChapterRecord & { member_count: number }) | null;
  canEditChapter: (chapterCode: string) => boolean;
  showcaseHtml: string;
  setShowcaseHtml: (v: string) => void;
  onSaveShowcase: (e: React.SyntheticEvent<HTMLFormElement>) => void;
}

export default function ChapterShowcaseCard(props: Props) {
  const { selectedChapterObj, canEditChapter, showcaseHtml, setShowcaseHtml, onSaveShowcase } = props;

  return (
          <div>
            {selectedChapterObj && canEditChapter(selectedChapterObj.code) ? (
              <form onSubmit={onSaveShowcase} className="card">
                <h3 style={{ marginTop: 0 }}>
                  Chapter Custom HTML — {selectedChapterObj.name} ({selectedChapterObj.code.toUpperCase()})
                </h3>
                <div className="field">
                  <label htmlFor="ch-showcase">Custom HTML / Embed</label>
                  <textarea
                    id="ch-showcase"
                    className="mono"
                    style={{ fontSize: "0.8rem" }}
                    value={showcaseHtml}
                    onChange={(e) => setShowcaseHtml(e.target.value)}
                    placeholder="Optional custom showcase markup for /<iso2> page"
                  />
                </div>
                <button type="submit" className="btn btn-ghost btn-sm">
                  Save Custom HTML
                </button>
              </form>
            ) : (
              <div className="card">
                <p style={{ margin: 0 }}>Select a chapter you manage to view or edit optional custom HTML.</p>
              </div>
            )}
          </div>
  );
}
