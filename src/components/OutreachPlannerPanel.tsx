import { useCallback, useEffect, useState } from "react";
import { uploadSelfServiceImage } from "../lib/client-media";
import type { PlanImage, serializePlan } from "../lib/leaders";
import { MAX_STORY_PARAGRAPHS, joinStory, splitStory } from "../lib/outreach-story";
import type { SessionUser } from "../lib/types";
import OutreachStoryPreview from "./OutreachStoryPreview";

export type PlanView = ReturnType<typeof serializePlan>;

interface Props {
  user: SessionUser;
  onBanner: (b: { kind: "ok" | "err"; text: string }) => void;
}

export const PLAN_STATUS_LABELS: Record<string, string> = {
  draft: "Draft",
  submitted: "Waiting for approval",
  changes_requested: "Returned with notes",
  approved: "Approved: write the story",
  report_submitted: "Story waiting to be published",
  published: "Published on the website",
  cancelled: "Cancelled",
};

const MAX_PHOTOS = 24;

const EMPTY_FORM = {
  title: "",
  startsOn: "",
  place: "",
  venue: "",
  audience: "",
  expectedReach: "",
  goals: "",
  team: "",
  needs: "",
};
type PlanForm = typeof EMPTY_FORM;
type Tab = "plan" | "story" | "preview";

const STEPS = ["Plan", "Approval", "Story & photos", "Published"] as const;
function stepIndex(status: string): number {
  if (status === "submitted") return 1;
  if (status === "approved" || status === "report_submitted") return 2;
  if (status === "published") return 3;
  return 0;
}

function formFromPlan(p: PlanView): PlanForm {
  return {
    title: p.title,
    startsOn: p.startsOn,
    place: p.place,
    venue: p.venue,
    audience: p.audience,
    expectedReach: p.expectedReach ? String(p.expectedReach) : "",
    goals: p.goals,
    team: p.team,
    needs: p.needs,
  };
}

async function callJson<T>(url: string, init?: RequestInit): Promise<{ ok: boolean; data: T & { error?: string } }> {
  const res = await fetch(url, { ...init, headers: init?.body ? { "content-type": "application/json" } : undefined });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  return { ok: res.ok, data };
}

export default function OutreachPlannerPanel({ onBanner }: Props) {
  const [loading, setLoading] = useState(true);
  const [linked, setLinked] = useState(true);
  const [plans, setPlans] = useState<PlanView[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [tab, setTab] = useState<Tab>("plan");
  const [form, setForm] = useState<PlanForm>(EMPTY_FORM);
  const [summary, setSummary] = useState("");
  const [paragraphs, setParagraphs] = useState<string[]>([""]);
  const [actualReach, setActualReach] = useState("");
  const [images, setImages] = useState<PlanImage[]>([]);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState<{ done: number; total: number } | null>(null);

  const selected = plans.find((p) => p.id === selectedId) || null;

  function select(p: PlanView | null) {
    setCreating(false);
    setSelectedId(p ? p.id : null);
    if (!p) return;
    setForm(formFromPlan(p));
    const story = splitStory(p.reportMd);
    setSummary(story.summary);
    setParagraphs(story.paragraphs.length ? story.paragraphs : [""]);
    setActualReach(p.actualReach ? String(p.actualReach) : "");
    setImages(p.images);
    setTab(["approved", "report_submitted", "published"].includes(p.status) ? "story" : "plan");
  }

  const load = useCallback(async () => {
    setLoading(true);
    const { ok, data } = await callJson<{ plans: PlanView[]; linked: boolean }>("/api/outreach-plans?scope=mine");
    if (ok) {
      const list = data.plans || [];
      setPlans(list);
      setLinked(data.linked !== false);
      // Open the outreach that needs the leader most, so the page never starts empty.
      const first =
        list.find((p) => p.status === "changes_requested") ||
        list.find((p) => p.status === "approved") ||
        list.find((p) => p.status === "draft") ||
        list[0];
      if (first) select(first);
    } else {
      onBanner({ kind: "err", text: data.error || "Could not load your outreach." });
    }
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onBanner]);

  useEffect(() => {
    void load();
  }, [load]);

  /** Update the list without resetting what the leader is typing. */
  function updateInList(next: PlanView | null) {
    if (!next) return;
    setPlans((prev) => [next, ...prev.filter((p) => p.id !== next.id)].sort((a, b) => b.startsOn.localeCompare(a.startsOn)));
  }
  function replacePlan(next: PlanView | null) {
    if (!next) return;
    updateInList(next);
    select(next);
  }

  const planBody = () => ({ ...form, expectedReach: Number(form.expectedReach) || 0 });
  const storyBody = () => ({ reportMd: joinStory(summary, paragraphs), actualReach: Number(actualReach) || 0, images });

  function startNew() {
    setSelectedId(null);
    setCreating(true);
    setForm(EMPTY_FORM);
  }

  async function createPlan(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    const { ok, data } = await callJson<{ plan: PlanView }>("/api/outreach-plans", { method: "POST", body: JSON.stringify(planBody()) });
    setBusy(false);
    if (!ok) return onBanner({ kind: "err", text: data.error || "Could not create the plan." });
    replacePlan(data.plan);
    onBanner({ kind: "ok", text: "Draft saved. Send it for approval when it's ready." });
  }

  async function patch(body: Record<string, unknown>, okText: string, keepEditing = false) {
    if (!selected) return;
    setBusy(true);
    const { ok, data } = await callJson<{ plan: PlanView }>(`/api/outreach-plans/${selected.id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    });
    setBusy(false);
    if (!ok) return onBanner({ kind: "err", text: data.error || "Could not save." });
    if (keepEditing) updateInList(data.plan);
    else replacePlan(data.plan);
    onBanner({ kind: "ok", text: okText });
  }

  async function deleteDraft() {
    if (!selected || !window.confirm("Delete this draft?")) return;
    setBusy(true);
    const { ok, data } = await callJson(`/api/outreach-plans/${selected.id}`, { method: "DELETE" });
    setBusy(false);
    if (!ok) return onBanner({ kind: "err", text: data.error || "Could not delete." });
    setPlans((prev) => prev.filter((p) => p.id !== selected.id));
    setSelectedId(null);
  }

  async function addPhotos(files: FileList | null) {
    if (!files || !selected) return;
    const room = Math.max(0, MAX_PHOTOS - images.length);
    const list = Array.from(files).slice(0, room);
    if (list.length < files.length) onBanner({ kind: "err", text: `A story can have up to ${MAX_PHOTOS} photos.` });
    let added: PlanImage[] = [];
    for (let i = 0; i < list.length; i++) {
      setUploading({ done: i, total: list.length });
      const res = await uploadSelfServiceImage<{ plan: PlanView }>(`/api/outreach-plans/${selected.id}/photos`, list[i], 1400);
      if (!res.ok) {
        onBanner({ kind: "err", text: res.error });
        break;
      }
      updateInList(res.data.plan);
      const known = new Set([...images, ...added].map((x) => x.url));
      added = [...added, ...(res.data.plan?.images || []).filter((x) => !known.has(x.url))];
    }
    setUploading(null);
    // Keep captions and order the leader already set; append the new photos.
    setImages((prev) => [...prev, ...added.filter((a) => !prev.some((p) => p.url === a.url))]);
    if (added.length) {
      onBanner({ kind: "ok", text: `${added.length} photo${added.length === 1 ? "" : "s"} added. Add captions, then save the story.` });
    }
  }

  const moveItem = <T,>(arr: T[], i: number, dir: -1 | 1): T[] => {
    const j = i + dir;
    if (j < 0 || j >= arr.length) return arr;
    const next = [...arr];
    [next[i], next[j]] = [next[j], next[i]];
    return next;
  };

  if (loading) return <div className="card">Loading your outreach…</div>;
  if (!linked) {
    return (
      <div className="card" style={{ maxWidth: "780px" }}>
        <h3 style={{ marginTop: 0 }}>My outreach</h3>
        <p>
          Your account isn't connected to your entry on your chapter's member list yet, and every outreach is credited to a
          youth leader. Ask your coordinator to press <strong>Link account</strong> next to your name (in{" "}
          <strong>Chapter &amp; members</strong>). Then come back here to plan your first outreach.
        </p>
      </div>
    );
  }

  const field = (
    key: keyof PlanForm,
    label: string,
    opts: { type?: string; textarea?: boolean; placeholder?: string; required?: boolean; hint?: string } = {},
  ) => (
    <div className="field">
      <label htmlFor={`op-${key}`}>
        {label}
        {opts.required ? " *" : ""}
      </label>
      {opts.textarea ? (
        <textarea id={`op-${key}`} value={form[key]} placeholder={opts.placeholder} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
      ) : (
        <input
          id={`op-${key}`}
          type={opts.type || "text"}
          required={opts.required}
          value={form[key]}
          placeholder={opts.placeholder}
          onChange={(e) => setForm({ ...form, [key]: e.target.value })}
        />
      )}
      {opts.hint && <span className="field-hint">{opts.hint}</span>}
    </div>
  );

  const planFields = (
    <>
      {field("title", "What's the outreach called?", { required: true, placeholder: "Rocks & minerals day at St. Mary's School" })}
      <div className="grid-2">
        {field("startsOn", "Date", { type: "date", required: true })}
        {field("place", "Town or city", { placeholder: "Pune", hint: "Shown publicly." })}
      </div>
      <div className="grid-2">
        {field("venue", "Venue", { placeholder: "School hall, contact person", hint: "Only your coordinator sees this." })}
        {field("audience", "Who is it for?", { placeholder: "Grade 6–8 students" })}
      </div>
      <div className="grid-2">
        {field("expectedReach", "How many people do you expect?", { type: "number" })}
        {field("team", "Who's helping?", { placeholder: "Other youth leaders" })}
      </div>
      {field("goals", "What will you do, and what should people take away?", {
        textarea: true,
        placeholder: "Activities, demos, the main idea you want them to remember…",
      })}
      {field("needs", "Anything you need from the chapter?", { textarea: true, placeholder: "Rock samples, handouts, a letter for the school…" })}
    </>
  );

  const groups: Array<{ label: string; items: PlanView[] }> = [
    { label: "Needs you", items: plans.filter((p) => ["draft", "changes_requested", "approved"].includes(p.status)) },
    { label: "With your coordinator", items: plans.filter((p) => ["submitted", "report_submitted"].includes(p.status)) },
    { label: "Published", items: plans.filter((p) => p.status === "published") },
    { label: "Cancelled", items: plans.filter((p) => p.status === "cancelled") },
  ].filter((g) => g.items.length > 0);

  const planEditable = Boolean(selected && (selected.status === "draft" || selected.status === "changes_requested"));
  const storyEditable = selected?.status === "approved";
  const storyLocked = Boolean(selected && ["draft", "submitted", "changes_requested", "cancelled"].includes(selected.status));

  return (
    <div className="split-panel outreach">
      <aside className="card outreach-list">
        <button type="button" className="btn btn-primary outreach-new" onClick={startNew}>
          + Plan an outreach
        </button>
        {plans.length === 0 && <p className="outreach-muted">No outreach yet. Plan your first one!</p>}
        {groups.map((g) => (
          <div key={g.label} className="outreach-group">
            <p className="outreach-group-label">{g.label}</p>
            <ul>
              {g.items.map((p) => (
                <li key={p.id}>
                  <button type="button" className={`outreach-item${p.id === selectedId ? " is-active" : ""}`} onClick={() => select(p)}>
                    <strong>{p.title}</strong>
                    <span>
                      {p.startsOn} · {PLAN_STATUS_LABELS[p.status] || p.status}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </aside>

      <section className="card outreach-detail">
        {!selected && !creating && (
          <div className="outreach-intro">
            <h3>How outreach works</h3>
            <ol className="outreach-flow">
              <li>
                <strong>Plan it</strong>
                <span>Say what, where and when, and send it to your coordinator.</span>
              </li>
              <li>
                <strong>Get approval</strong>
                <span>Once approved it shows as "Coming up" on i-gymyouth.org.</span>
              </li>
              <li>
                <strong>Write the story</strong>
                <span>After the event: a summary, as many paragraphs as you like and up to {MAX_PHOTOS} photos.</span>
              </li>
              <li>
                <strong>Published</strong>
                <span>Your coordinator publishes it on the public outreach page with your name.</span>
              </li>
            </ol>
            <button type="button" className="btn btn-primary" onClick={startNew}>
              Plan an outreach
            </button>
          </div>
        )}

        {creating && (
          <form onSubmit={createPlan}>
            <h3 style={{ marginTop: 0 }}>Plan a new outreach</h3>
            {planFields}
            <button type="submit" className="btn btn-primary" disabled={busy}>
              Save draft
            </button>
          </form>
        )}

        {selected && (
          <>
            <header className="outreach-head">
              <span className={`outreach-pill outreach-pill--${selected.status}`}>{PLAN_STATUS_LABELS[selected.status] || selected.status}</span>
              <h3>{selected.title}</h3>
              <p className="outreach-muted">
                {selected.startsOn}
                {selected.place ? ` · ${selected.place}` : ""}
              </p>
            </header>

            {selected.status !== "cancelled" && (
              <ol className="outreach-steps" aria-label="Progress">
                {STEPS.map((s, i) => {
                  const cur = stepIndex(selected.status);
                  const state = i < cur || selected.status === "published" ? "done" : i === cur ? "current" : "todo";
                  return (
                    <li key={s} className={`is-${state}`}>
                      <span className="outreach-step-dot">{state === "done" ? "✓" : i + 1}</span>
                      {s}
                    </li>
                  );
                })}
              </ol>
            )}

            {selected.reviewNote && (selected.status === "changes_requested" || selected.status === "approved") && (
              <div className={`outreach-note${selected.status === "changes_requested" ? " outreach-note--returned" : ""}`}>
                <strong>Note from your coordinator:</strong> {selected.reviewNote}
              </div>
            )}

            <div className="subtabs outreach-tabs" role="tablist">
              {(["plan", "story", "preview"] as Tab[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  role="tab"
                  aria-selected={tab === t}
                  className={`btn btn-sm ${tab === t ? "btn-primary" : "btn-ghost"}`}
                  onClick={() => setTab(t)}
                >
                  {t === "plan" ? "Plan" : t === "story" ? `Story & photos${images.length ? ` (${images.length})` : ""}` : "Preview"}
                </button>
              ))}
            </div>

            {tab === "plan" &&
              (planEditable ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void patch(planBody(), "Saved.");
                  }}
                >
                  {planFields}
                  <div className="outreach-actions">
                    <button type="submit" className="btn btn-ghost" disabled={busy}>
                      Save
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={busy}
                      onClick={() => void patch({ ...planBody(), action: "submit" }, "Sent to your coordinator.")}
                    >
                      Send for approval
                    </button>
                    {selected.status === "draft" && (
                      <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void deleteDraft()}>
                        Delete draft
                      </button>
                    )}
                  </div>
                </form>
              ) : (
                <dl className="outreach-facts">
                  <div>
                    <dt>Date</dt>
                    <dd>{selected.startsOn}</dd>
                  </div>
                  <div>
                    <dt>Where</dt>
                    <dd>
                      {selected.place}
                      {selected.venue ? ` · ${selected.venue}` : ""}
                    </dd>
                  </div>
                  <div>
                    <dt>Audience</dt>
                    <dd>
                      {selected.audience}
                      {selected.expectedReach ? ` (about ${selected.expectedReach})` : ""}
                    </dd>
                  </div>
                  {selected.team && (
                    <div>
                      <dt>Team</dt>
                      <dd>{selected.team}</dd>
                    </div>
                  )}
                  <div className="outreach-facts-wide">
                    <dt>Plan</dt>
                    <dd>{selected.goals}</dd>
                  </div>
                  {selected.needs && (
                    <div className="outreach-facts-wide">
                      <dt>Needs</dt>
                      <dd>{selected.needs}</dd>
                    </div>
                  )}
                </dl>
              ))}

            {tab === "story" && (
              <div className="outreach-story">
                {storyLocked && (
                  <div className="outreach-note">
                    You'll write the story here once your coordinator approves the plan: a short summary, as many paragraphs as you
                    like, and up to {MAX_PHOTOS} photos. Open <strong>Preview</strong> any time to see how it will look.
                  </div>
                )}
                {selected.status === "report_submitted" && (
                  <div className="outreach-note">
                    Sent to your coordinator, who will publish it on i-gymyouth.org. Open <strong>Preview</strong> to see how it will
                    look.
                  </div>
                )}
                {selected.status === "published" && (
                  <div className="outreach-note outreach-note--done">
                    Published on the{" "}
                    <a href="https://i-gymyouth.org/events/outreach" target="_blank" rel="noopener noreferrer">
                      public outreach page
                    </a>
                    .
                  </div>
                )}

                <fieldset disabled={!storyEditable} className="outreach-fieldset">
                  <div className="field">
                    <label htmlFor="op-summary">Summary</label>
                    <textarea
                      id="op-summary"
                      rows={2}
                      value={summary}
                      onChange={(e) => setSummary(e.target.value)}
                      placeholder="One or two sentences: what happened and who came."
                    />
                    <span className="field-hint">Shown first, in larger text, and on the story card.</span>
                  </div>

                  <div className="outreach-paras">
                    <p className="outreach-label">Paragraphs</p>
                    {paragraphs.map((para, i) => (
                      <div key={i} className="outreach-para">
                        <span className="outreach-para-num">{i + 1}</span>
                        <textarea
                          aria-label={`Paragraph ${i + 1}`}
                          rows={4}
                          value={para}
                          onChange={(e) => setParagraphs(paragraphs.map((x, j) => (j === i ? e.target.value : x)))}
                          placeholder={i === 0 ? "What did you do? What did people enjoy or ask about?" : "Keep going…"}
                        />
                        {storyEditable && (
                          <div className="outreach-para-tools">
                            <button type="button" onClick={() => setParagraphs(moveItem(paragraphs, i, -1))} disabled={i === 0} aria-label="Move up">
                              ↑
                            </button>
                            <button
                              type="button"
                              onClick={() => setParagraphs(moveItem(paragraphs, i, 1))}
                              disabled={i === paragraphs.length - 1}
                              aria-label="Move down"
                            >
                              ↓
                            </button>
                            <button
                              type="button"
                              onClick={() => setParagraphs(paragraphs.length > 1 ? paragraphs.filter((_, j) => j !== i) : [""])}
                              aria-label="Remove paragraph"
                            >
                              ✕
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                    {storyEditable && paragraphs.length < MAX_STORY_PARAGRAPHS && (
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setParagraphs([...paragraphs, ""])}>
                        + Add paragraph
                      </button>
                    )}
                  </div>

                  <div className="field" style={{ maxWidth: "240px" }}>
                    <label htmlFor="op-reach">People reached</label>
                    <input id="op-reach" type="number" value={actualReach} onChange={(e) => setActualReach(e.target.value)} />
                  </div>
                </fieldset>

                <div className="outreach-photos">
                  <div className="outreach-photos-head">
                    <p className="outreach-label">
                      Photos ({images.length}/{MAX_PHOTOS})
                    </p>
                    {storyEditable && images.length < MAX_PHOTOS && (
                      <label className="btn btn-ghost btn-sm outreach-upload">
                        {uploading ? `Uploading ${uploading.done + 1} of ${uploading.total}…` : "+ Add photos"}
                        <input
                          type="file"
                          multiple
                          accept="image/jpeg,image/png,image/webp"
                          disabled={busy || Boolean(uploading)}
                          onChange={(e) => {
                            void addPhotos(e.target.files);
                            e.target.value = "";
                          }}
                        />
                      </label>
                    )}
                  </div>
                  {images.length === 0 && <p className="outreach-muted">No photos yet. You can choose several at once.</p>}
                  <div className="outreach-photo-grid">
                    {images.map((img, i) => (
                      <figure key={img.url} className="outreach-photo">
                        <div className="outreach-photo-img">
                          <img src={img.url} alt={img.alt} />
                          {i === 0 && <span className="outreach-cover">Cover</span>}
                        </div>
                        <input
                          value={img.caption}
                          disabled={!storyEditable}
                          placeholder="Caption: what's happening?"
                          onChange={(e) => setImages(images.map((x, j) => (j === i ? { ...x, caption: e.target.value, alt: e.target.value } : x)))}
                        />
                        {storyEditable && (
                          <div className="outreach-photo-tools">
                            <button type="button" onClick={() => setImages(moveItem(images, i, -1))} disabled={i === 0} aria-label="Move left">
                              ←
                            </button>
                            <button
                              type="button"
                              onClick={() => setImages(moveItem(images, i, 1))}
                              disabled={i === images.length - 1}
                              aria-label="Move right"
                            >
                              →
                            </button>
                            {i !== 0 && (
                              <button type="button" onClick={() => setImages([images[i], ...images.filter((_, j) => j !== i)])}>
                                Make cover
                              </button>
                            )}
                            <button type="button" onClick={() => setImages(images.filter((_, j) => j !== i))}>
                              Remove
                            </button>
                          </div>
                        )}
                      </figure>
                    ))}
                  </div>
                  {storyEditable && (
                    <p className="field-hint">
                      The first photo is the cover. Only share photos where everyone shown agreed (for under-16s, a parent or teacher
                      too). Photos become public when the story is published.
                    </p>
                  )}
                </div>

                {storyEditable && (
                  <div className="outreach-actions">
                    <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void patch(storyBody(), "Story saved.", true)}>
                      Save story
                    </button>
                    <button type="button" className="btn btn-ghost" onClick={() => setTab("preview")}>
                      Preview
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={busy || !summary.trim()}
                      onClick={() => void patch({ ...storyBody(), action: "submit_report" }, "Sent to your coordinator for publishing.")}
                    >
                      Send for publishing
                    </button>
                  </div>
                )}
              </div>
            )}

            {tab === "preview" && (
              <div>
                <p className="outreach-muted" style={{ marginTop: 0 }}>
                  How your story will look on i-gymyouth.org once it's published
                  {storyEditable ? ", including changes you haven't saved yet" : ""}.
                </p>
                <OutreachStoryPreview
                  title={selected.title}
                  startsOn={selected.startsOn}
                  place={selected.place}
                  audience={selected.audience}
                  team={selected.team}
                  actualReach={Number(actualReach) || 0}
                  reportMd={joinStory(summary, paragraphs)}
                  images={images}
                  leaderName={selected.leaderName ?? null}
                  chapterCode={selected.chapterCode}
                />
              </div>
            )}

            {!["published", "cancelled", "draft"].includes(selected.status) && (
              <button
                type="button"
                className="outreach-cancel"
                disabled={busy}
                onClick={() => {
                  if (window.confirm("Cancel this outreach?")) void patch({ action: "cancel" }, "Outreach cancelled.");
                }}
              >
                Cancel this outreach
              </button>
            )}
          </>
        )}
      </section>
    </div>
  );
}
