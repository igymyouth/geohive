import { useCallback, useEffect, useState } from "react";
import { uploadSelfServiceImage } from "../lib/client-media";
import type { PlanImage, serializePlan } from "../lib/leaders";
import type { SessionUser } from "../lib/types";

export type PlanView = ReturnType<typeof serializePlan>;

interface Props {
  user: SessionUser;
  onBanner: (b: { kind: "ok" | "err"; text: string }) => void;
}

export const PLAN_STATUS_LABELS: Record<string, string> = {
  draft: "Draft",
  submitted: "Waiting for approval",
  changes_requested: "Returned with notes",
  approved: "Approved — go do it!",
  report_submitted: "Report waiting for review",
  published: "Published on the website",
  cancelled: "Cancelled",
};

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
  const res = await fetch(url, {
    ...init,
    headers: init?.body ? { "content-type": "application/json" } : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  return { ok: res.ok, data };
}

export default function OutreachPlannerPanel({ onBanner }: Props) {
  const [loading, setLoading] = useState(true);
  const [linked, setLinked] = useState(true);
  const [plans, setPlans] = useState<PlanView[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState<PlanForm>(EMPTY_FORM);
  const [reportMd, setReportMd] = useState("");
  const [actualReach, setActualReach] = useState("");
  const [images, setImages] = useState<PlanImage[]>([]);
  const [busy, setBusy] = useState(false);

  const selected = plans.find((p) => p.id === selectedId) || null;

  const load = useCallback(async () => {
    setLoading(true);
    const { ok, data } = await callJson<{ plans: PlanView[]; linked: boolean }>("/api/outreach-plans?scope=mine");
    if (ok) {
      setPlans(data.plans || []);
      setLinked(data.linked !== false);
    } else {
      onBanner({ kind: "err", text: data.error || "Could not load your outreach plans." });
    }
    setLoading(false);
  }, [onBanner]);

  useEffect(() => {
    void load();
  }, [load]);

  function select(p: PlanView | null) {
    setCreating(false);
    setSelectedId(p ? p.id : null);
    if (p) {
      setForm(formFromPlan(p));
      setReportMd(p.reportMd || "");
      setActualReach(p.actualReach ? String(p.actualReach) : "");
      setImages(p.images);
    }
  }

  function startNew() {
    setSelectedId(null);
    setCreating(true);
    setForm(EMPTY_FORM);
  }

  function replacePlan(next: PlanView | null) {
    if (!next) return;
    setPlans((prev) => {
      const others = prev.filter((p) => p.id !== next.id);
      return [next, ...others].sort((a, b) => b.startsOn.localeCompare(a.startsOn));
    });
    select(next);
  }

  const planBody = () => ({ ...form, expectedReach: Number(form.expectedReach) || 0 });

  async function createPlan(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    const { ok, data } = await callJson<{ plan: PlanView }>("/api/outreach-plans", {
      method: "POST",
      body: JSON.stringify(planBody()),
    });
    setBusy(false);
    if (!ok) return onBanner({ kind: "err", text: data.error || "Could not create the plan." });
    replacePlan(data.plan);
    onBanner({ kind: "ok", text: "Draft saved. Submit it when it's ready for your coordinator." });
  }

  async function patch(body: Record<string, unknown>, okText: string) {
    if (!selected) return;
    setBusy(true);
    const { ok, data } = await callJson<{ plan: PlanView }>(`/api/outreach-plans/${selected.id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    });
    setBusy(false);
    if (!ok) return onBanner({ kind: "err", text: data.error || "Could not save." });
    replacePlan(data.plan);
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

  async function addPhoto(file: File | undefined) {
    if (!file || !selected) return;
    const caption = window.prompt("Caption for this photo (what's happening?)", "") || "";
    setBusy(true);
    const qs = new URLSearchParams({ caption, alt: caption });
    const res = await uploadSelfServiceImage<{ plan: PlanView }>(
      `/api/outreach-plans/${selected.id}/photos?${qs.toString()}`,
      file,
      1400,
    );
    setBusy(false);
    if (!res.ok) return onBanner({ kind: "err", text: res.error });
    replacePlan(res.data.plan);
  }

  if (loading) return <div className="card">Loading your outreach plans…</div>;
  if (!linked) {
    return (
      <div className="card" style={{ maxWidth: "780px" }}>
        <h3 style={{ marginTop: 0 }}>My outreach</h3>
        <p>
          Your account isn't connected to your entry on your chapter's member list yet, and every outreach is
          credited to a youth leader. Ask your chapter coordinator to press <strong>Link account</strong> next to your
          name (in <strong>Chapter &amp; members</strong>). Then come back here to plan your first outreach.
        </p>
      </div>
    );
  }

  const field = (key: keyof PlanForm, label: string, opts: { type?: string; textarea?: boolean; placeholder?: string; required?: boolean } = {}) => (
    <div className="field">
      <label htmlFor={`op-${key}`}>
        {label}
        {opts.required ? " *" : ""}
      </label>
      {opts.textarea ? (
        <textarea
          id={`op-${key}`}
          value={form[key]}
          placeholder={opts.placeholder}
          onChange={(e) => setForm({ ...form, [key]: e.target.value })}
        />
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
    </div>
  );

  const planFields = (
    <>
      {field("title", "What's the outreach called?", { required: true, placeholder: "Rocks & minerals day at St. Mary's School" })}
      <div className="grid-2">
        {field("startsOn", "Date", { type: "date", required: true })}
        {field("place", "Town / city (shown publicly)", { placeholder: "Pune" })}
      </div>
      <div className="grid-2">
        {field("venue", "Venue (internal only)", { placeholder: "School hall, address, contact person" })}
        {field("audience", "Who is it for?", { placeholder: "Grade 6–8 students" })}
      </div>
      <div className="grid-2">
        {field("expectedReach", "How many people do you expect?", { type: "number" })}
        {field("team", "Who's helping?", { placeholder: "Names of other youth leaders" })}
      </div>
      {field("goals", "What will you do, and what should people take away?", {
        textarea: true,
        placeholder: "Activities, demos, the main idea you want them to remember…",
      })}
      {field("needs", "Anything you need from the chapter?", {
        textarea: true,
        placeholder: "Rock samples, printed handouts, a letter for the school…",
      })}
    </>
  );

  const planEditable = selected && (selected.status === "draft" || selected.status === "changes_requested");
  const reportEditable = selected && selected.status === "approved";

  return (
    <div className="split-panel">
      <div className="card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.75rem" }}>
          <h3 style={{ margin: 0 }}>Your plans</h3>
          <button type="button" className="btn btn-primary btn-sm" onClick={startNew}>
            + Plan one
          </button>
        </div>
        {plans.length === 0 && <p style={{ fontSize: "0.9rem" }}>No outreach yet. Plan your first one!</p>}
        <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
          {plans.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => select(p)}
                className={`btn btn-sm ${p.id === selectedId ? "btn-primary" : "btn-ghost"}`}
                style={{ width: "100%", textAlign: "left", display: "block", marginBottom: "0.35rem" }}
              >
                <strong>{p.title}</strong>
                <br />
                <small>
                  {p.startsOn} · {PLAN_STATUS_LABELS[p.status] || p.status}
                </small>
              </button>
            </li>
          ))}
        </ul>
      </div>

      <div className="card">
        {!selected && !creating && (
          <div>
            <h3 style={{ marginTop: 0 }}>How outreach works</h3>
            <ol style={{ paddingLeft: "1.2rem", lineHeight: 1.6 }}>
              <li>Plan it here and submit it to your chapter coordinator.</li>
              <li>Once approved, it shows as <em>upcoming</em> on your page and the outreach page (title, date and town only).</li>
              <li>After the event, write a short report and add photos.</li>
              <li>Your coordinator publishes it as an outreach story with your name on it.</li>
            </ol>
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
          <div>
            <span className="eyebrow">{PLAN_STATUS_LABELS[selected.status] || selected.status}</span>
            <h3 style={{ marginTop: "0.25rem" }}>{selected.title}</h3>

            {selected.reviewNote && (selected.status === "changes_requested" || selected.status === "approved") && (
              <div className="notice" style={{ marginBottom: "1rem", border: "1px solid var(--rust)" }}>
                <strong>Note from your coordinator:</strong> {selected.reviewNote}
              </div>
            )}

            {planEditable && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void patch(planBody(), "Saved.");
                }}
              >
                {planFields}
                <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                  <button type="submit" className="btn btn-ghost" disabled={busy}>
                    Save
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={busy}
                    onClick={() => void patch({ ...planBody(), action: "submit" }, "Sent to your coordinator.")}
                  >
                    Save &amp; Submit for Approval
                  </button>
                  {selected.status === "draft" && (
                    <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void deleteDraft()}>
                      Delete draft
                    </button>
                  )}
                </div>
              </form>
            )}

            {!planEditable && (
              <dl style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "0.3rem 1rem", fontSize: "0.9rem" }}>
                <dt>Date</dt>
                <dd style={{ margin: 0 }}>{selected.startsOn}</dd>
                <dt>Where</dt>
                <dd style={{ margin: 0 }}>
                  {selected.place}
                  {selected.venue ? ` — ${selected.venue}` : ""}
                </dd>
                <dt>Audience</dt>
                <dd style={{ margin: 0 }}>{selected.audience}</dd>
                <dt>Plan</dt>
                <dd style={{ margin: 0, whiteSpace: "pre-wrap" }}>{selected.goals}</dd>
              </dl>
            )}

            {(reportEditable || selected.status === "report_submitted" || selected.status === "published") && (
              <div style={{ marginTop: "1.25rem" }}>
                <h4>After the event: your report</h4>
                <div className="field">
                  <label htmlFor="op-report">How did it go? A few short paragraphs; the first one becomes the story's summary</label>
                  <textarea
                    id="op-report"
                    rows={8}
                    disabled={!reportEditable}
                    value={reportMd}
                    onChange={(e) => setReportMd(e.target.value)}
                  />
                </div>
                <div className="field" style={{ maxWidth: "240px" }}>
                  <label htmlFor="op-reach">People reached</label>
                  <input
                    id="op-reach"
                    type="number"
                    disabled={!reportEditable}
                    value={actualReach}
                    onChange={(e) => setActualReach(e.target.value)}
                  />
                </div>

                <div className="field">
                  <label>Photos ({images.length}/8)</label>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: "0.75rem" }}>
                    {images.map((img, i) => (
                      <figure key={img.url} style={{ margin: 0 }}>
                        <img src={img.url} alt={img.alt} style={{ width: "100%", aspectRatio: "4 / 3", objectFit: "cover" }} />
                        <input
                          value={img.caption}
                          disabled={!reportEditable}
                          placeholder="Caption"
                          onChange={(e) =>
                            setImages(images.map((x, j) => (j === i ? { ...x, caption: e.target.value, alt: e.target.value } : x)))
                          }
                        />
                        {reportEditable && (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => setImages(images.filter((_, j) => j !== i))}
                          >
                            Remove
                          </button>
                        )}
                      </figure>
                    ))}
                  </div>
                  {reportEditable && images.length < 8 && (
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      disabled={busy}
                      style={{ marginTop: "0.5rem" }}
                      onChange={(e) => {
                        void addPhoto(e.target.files?.[0]);
                        e.target.value = "";
                      }}
                    />
                  )}
                  {reportEditable && (
                    <small style={{ display: "block", marginTop: "0.35rem" }}>
                      Only share photos where everyone shown agreed to be photographed (and, for under-16s, a parent or
                      teacher agreed). Photos are public once the story is published.
                    </small>
                  )}
                </div>

                {reportEditable && (
                  <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      disabled={busy}
                      onClick={() => void patch({ reportMd, actualReach: Number(actualReach) || 0, images }, "Report saved.")}
                    >
                      Save report
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={busy}
                      onClick={() =>
                        void patch(
                          { reportMd, actualReach: Number(actualReach) || 0, images, action: "submit_report" },
                          "Report sent to your coordinator for publishing.",
                        )
                      }
                    >
                      Submit report
                    </button>
                  </div>
                )}
              </div>
            )}

            {selected.status !== "published" && selected.status !== "cancelled" && selected.status !== "draft" && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ marginTop: "1rem" }}
                disabled={busy}
                onClick={() => {
                  if (window.confirm("Cancel this outreach?")) void patch({ action: "cancel" }, "Outreach cancelled.");
                }}
              >
                Cancel this outreach
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
