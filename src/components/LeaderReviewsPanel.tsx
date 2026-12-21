import { useCallback, useEffect, useState } from "react";
import type { ProfileEdit } from "../lib/leaders";
import type { SessionUser } from "../lib/types";
import { PLAN_STATUS_LABELS, type PlanView } from "./OutreachPlannerPanel";
import OutreachStoryPreview from "./OutreachStoryPreview";

interface PageReview {
  memberId: string;
  chapterCode: string;
  fullName: string;
  roleTitle: string;
  submittedAt: string;
  current: ProfileEdit;
  proposed: ProfileEdit | null;
}

interface AccessRequestView {
  id: string;
  email: string;
  fullName: string;
  chapterCode: string;
  chapterName: string | null;
  memberId: string | null;
  memberName: string | null;
  memberRole: string | null;
  message: string;
  createdAt: string;
}

interface MemberOption {
  id: string;
  fullName: string;
  roleTitle: string;
}

interface Props {
  user: SessionUser;
  onBanner: (b: { kind: "ok" | "err"; text: string }) => void;
}

const FIELD_LABELS: Array<[keyof ProfileEdit, string]> = [
  ["fullName", "Name"],
  ["slug", "Web address"],
  ["photoUrl", "Photo"],
  ["institution", "Institution"],
  ["researchInterests", "Interests"],
  ["bio", "Card bio"],
  ["bioMd", "Full bio"],
  ["linksJson", "Links"],
];

async function postJson<T>(url: string, body: unknown): Promise<{ ok: boolean; data: T & { error?: string } }> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return { ok: res.ok, data: (await res.json().catch(() => ({}))) as T & { error?: string } };
}

export default function LeaderReviewsPanel({ onBanner }: Props) {
  const [loading, setLoading] = useState(true);
  const [pages, setPages] = useState<PageReview[]>([]);
  const [plans, setPlans] = useState<PlanView[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [requests, setRequests] = useState<AccessRequestView[]>([]);
  const [claimable, setClaimable] = useState<Record<string, MemberOption[]>>({});
  const [linkChoice, setLinkChoice] = useState<Record<string, string>>({});
  const [show, setShow] = useState<"all" | "access" | "pages" | "outreach">("all");
  const [noteOpen, setNoteOpen] = useState<Record<string, boolean>>({});

  const load = useCallback(async () => {
    setLoading(true);
    const [p, o, a] = await Promise.all([
      fetch("/api/members/reviews").then((r) => r.json().catch(() => ({}))),
      fetch("/api/outreach-plans?scope=review").then((r) => r.json().catch(() => ({}))),
      fetch("/api/access-requests").then((r) => r.json().catch(() => ({}))),
    ]);
    setPages((p as { reviews?: PageReview[] }).reviews || []);
    setPlans((o as { plans?: PlanView[] }).plans || []);
    const reqs = (a as { requests?: AccessRequestView[] }).requests || [];
    setRequests(reqs);
    setLinkChoice(Object.fromEntries(reqs.map((r) => [r.id, r.memberId || "new"])));
    const codes = [...new Set(reqs.map((r) => r.chapterCode))];
    const lists = await Promise.all(
      codes.map((c) =>
        fetch(`/api/access-requests/options?chapter=${encodeURIComponent(c)}`)
          .then((r) => r.json() as Promise<Record<string, unknown>>)
          .then((d: { members?: MemberOption[] } & Record<string, unknown>) => [c, d.members || []] as const)
          .catch(() => [c, [] as MemberOption[]] as const),
      ),
    );
    setClaimable(Object.fromEntries(lists));
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function reviewAccess(r: AccessRequestView, action: "approve" | "decline") {
    setBusy(r.id);
    const { ok, data } = await postJson<{ createdMember?: boolean; emailSent?: boolean }>(`/api/access-requests/${r.id}`, {
      action,
      memberId: linkChoice[r.id] || "new",
      note: notes[r.id] || "",
    });
    setBusy(null);
    if (!ok) return onBanner({ kind: "err", text: data.error || "Review failed." });
    onBanner({
      kind: "ok",
      text:
        action === "decline"
          ? `Declined ${r.fullName}'s request.`
          : `${r.fullName} can now sign in${data.emailSent ? " (email sent)" : ""}.` +
            (data.createdMember ? " A new member entry was made for them, hidden from the website until you show it in Chapter & members." : ""),
    });
    setRequests((prev) => prev.filter((x) => x.id !== r.id));
  }

  async function reviewPage(memberId: string, action: "approve" | "return") {
    setBusy(memberId);
    const { ok, data } = await postJson("/api/members/reviews", { memberId, action, note: notes[memberId] || "" });
    setBusy(null);
    if (!ok) return onBanner({ kind: "err", text: data.error || "Review failed." });
    onBanner({ kind: "ok", text: action === "approve" ? "Page published." : "Returned to the youth leader." });
    setPages((prev) => prev.filter((r) => r.memberId !== memberId));
  }

  async function reviewPlan(id: string, action: "approve" | "request_changes" | "publish") {
    setBusy(id);
    const { ok, data } = await postJson<{ plan: PlanView; storySlug: string | null }>(
      `/api/outreach-plans/${id}/review`,
      { action, note: notes[id] || "" },
    );
    setBusy(null);
    if (!ok) return onBanner({ kind: "err", text: data.error || "Review failed." });
    const text =
      action === "publish"
        ? `Published as outreach story "${data.storySlug}".`
        : action === "approve"
          ? "Plan approved. It now shows as upcoming outreach."
          : "Sent back with your note.";
    onBanner({ kind: "ok", text });
    setPlans((prev) => prev.map((p) => (p.id === id && data.plan ? data.plan : p)));
  }

  const noteBox = (key: string) => (
    <input
      value={notes[key] || ""}
      onChange={(e) => setNotes({ ...notes, [key]: e.target.value })}
      placeholder="Note for the youth leader (needed to return)"
      style={{ flex: "1 1 240px" }}
    />
  );

  if (loading) return <div className="card">Loading reviews…</div>;

  const waitingPlans = plans.filter((p) => p.status === "submitted" || p.status === "report_submitted");
  const otherPlans = plans.filter((p) => !waitingPlans.includes(p));

  const total = requests.length + pages.length + waitingPlans.length;
  const filters: Array<[typeof show, string, number]> = [
    ["all", "Everything", total],
    ["access", "Join requests", requests.length],
    ["pages", "Page edits", pages.length],
    ["outreach", "Outreach", waitingPlans.length],
  ];

  return (
    <div style={{ display: "grid", gap: "1.25rem" }}>
      <div className="reviews-bar">
        <div className="seg" role="group" aria-label="Show">
          {filters.map(([key, label, n]) => (
            <button key={key} type="button" className={`btn btn-sm ${show === key ? "btn-primary" : "btn-ghost"}`} onClick={() => setShow(key)}>
              {label} <span className="reviews-n">{n}</span>
            </button>
          ))}
        </div>
      </div>

      {total === 0 && (
        <div className="card reviews-empty">
          <span className="overview-check" aria-hidden="true">
            ✓
          </span>
          <div>
            <strong>All caught up.</strong>
            <p>Nobody is waiting to join, and there are no page edits or outreach to review.</p>
          </div>
        </div>
      )}

      {(show === "all" ? requests.length > 0 : show === "access") && (
      <div className="card">
        <h3 style={{ marginTop: 0 }}>Join requests ({requests.length})</h3>
        {requests.length === 0 && <p style={{ fontSize: "0.9rem" }}>Nobody is waiting to join.</p>}
        <div className="jr-list">
          {requests.map((r) => {
            const initials = r.fullName
              .split(/\s+/)
              .map((w) => w[0] || "")
              .slice(0, 2)
              .join("")
              .toUpperCase();
            const choice = linkChoice[r.id] || "new";
            return (
              <article key={r.id} className="jr-card">
                <header className="jr-head">
                  <span className="jr-avatar" aria-hidden="true">
                    {initials}
                  </span>
                  <div className="jr-who">
                    <strong>{r.fullName}</strong>
                    <span className="jr-email">{r.email}</span>
                  </div>
                  <div className="jr-tags">
                    <span className="tag">{(r.chapterName || r.chapterCode).toString()}</span>
                    <span className="jr-date">{r.createdAt.slice(0, 10)}</span>
                  </div>
                </header>

                {r.message && <blockquote className="jr-message">{r.message}</blockquote>}

                <div className="jr-match">
                  <label htmlFor={`ar-${r.id}`}>Which member entry is theirs?</label>
                  <select id={`ar-${r.id}`} value={choice} onChange={(e) => setLinkChoice({ ...linkChoice, [r.id]: e.target.value })}>
                    <option value="new">They're new: create an entry for them</option>
                    {(claimable[r.chapterCode] || []).map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.fullName} ({m.roleTitle}){m.id === r.memberId ? ": they chose this" : ""}
                      </option>
                    ))}
                  </select>
                  <span className="field-hint">
                    {choice === "new"
                      ? "A new entry is made, hidden from the website until you show it in Chapter & members."
                      : choice === r.memberId
                        ? "They picked this entry themselves when asking to join."
                        : "Their account will be linked to this entry."}
                  </span>
                </div>

                {noteOpen[r.id] && (
                  <input
                    className="jr-note"
                    value={notes[r.id] || ""}
                    onChange={(e) => setNotes({ ...notes, [r.id]: e.target.value })}
                    placeholder="Optional note, included in the email to them"
                  />
                )}

                <footer className="jr-actions">
                  {!noteOpen[r.id] && (
                    <button type="button" className="jr-link" onClick={() => setNoteOpen({ ...noteOpen, [r.id]: true })}>
                      Add a note
                    </button>
                  )}
                  <span className="jr-spacer" />
                  <button type="button" className="btn btn-ghost btn-sm" disabled={busy === r.id} onClick={() => void reviewAccess(r, "decline")}>
                    Decline
                  </button>
                  <button type="button" className="btn btn-primary btn-sm" disabled={busy === r.id} onClick={() => void reviewAccess(r, "approve")}>
                    Approve
                  </button>
                </footer>
              </article>
            );
          })}
        </div>
      </div>

      )}

      {(show === "all" ? pages.length > 0 : show === "pages") && (
      <div className="card">
        <h3 style={{ marginTop: 0 }}>Page edits ({pages.length})</h3>
        {pages.length === 0 && <p style={{ fontSize: "0.9rem" }}>Nothing waiting.</p>}
        {pages.map((r) => (
          <div key={r.memberId} style={{ borderTop: "1px solid var(--line)", paddingTop: "0.9rem", marginTop: "0.9rem" }}>
            <strong>
              {r.fullName} · {r.roleTitle} ({r.chapterCode.toUpperCase()})
            </strong>{" "}
            <small>sent {String(r.submittedAt).slice(0, 10)}</small>
            <table style={{ width: "100%", fontSize: "0.86rem", marginTop: "0.5rem", borderCollapse: "collapse" }}>
              <thead>
                <tr>
                  <th style={{ textAlign: "left", width: "8rem" }} />
                  <th style={{ textAlign: "left" }}>Live now</th>
                  <th style={{ textAlign: "left" }}>Proposed</th>
                </tr>
              </thead>
              <tbody>
                {FIELD_LABELS.filter(([k]) => r.proposed && r.proposed[k] !== r.current[k]).map(([k, label]) => (
                  <tr key={k} style={{ verticalAlign: "top" }}>
                    <td>{label}</td>
                    {[r.current[k], r.proposed?.[k] ?? ""].map((v, i) => (
                      <td key={i} style={{ whiteSpace: "pre-wrap", wordBreak: "break-word", paddingRight: "0.75rem" }}>
                        {k === "photoUrl" && v ? (
                          <img src={String(v)} alt="" width={72} height={72} style={{ objectFit: "cover", borderRadius: "50%" }} />
                        ) : (
                          String(v || "—")
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginTop: "0.6rem" }}>
              {noteBox(r.memberId)}
              <button type="button" className="btn btn-primary btn-sm" disabled={busy === r.memberId} onClick={() => void reviewPage(r.memberId, "approve")}>
                Approve &amp; publish
              </button>
              <button type="button" className="btn btn-ghost btn-sm" disabled={busy === r.memberId} onClick={() => void reviewPage(r.memberId, "return")}>
                Return with note
              </button>
            </div>
          </div>
        ))}
      </div>

      )}

      {(show === "all" ? waitingPlans.length > 0 : show === "outreach") && (
      <div className="card">
        <h3 style={{ marginTop: 0 }}>Outreach waiting for you ({waitingPlans.length})</h3>
        {waitingPlans.length === 0 && <p style={{ fontSize: "0.9rem" }}>Nothing waiting.</p>}
        {waitingPlans.map((p) => (
          <div key={p.id} style={{ borderTop: "1px solid var(--line)", paddingTop: "0.9rem", marginTop: "0.9rem" }}>
            <span className="eyebrow">{PLAN_STATUS_LABELS[p.status]}</span>
            <h4 style={{ margin: "0.2rem 0" }}>{p.title}</h4>
            <small>
              {p.leaderName} ({p.chapterCode.toUpperCase()}) · {p.startsOn} · {p.place}
              {p.venue ? ` — ${p.venue}` : ""}
            </small>
            <dl style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "0.3rem 1rem", fontSize: "0.88rem" }}>
              <dt>Audience</dt>
              <dd style={{ margin: 0 }}>
                {p.audience} {p.expectedReach ? `(~${p.expectedReach})` : ""}
              </dd>
              <dt>Plan</dt>
              <dd style={{ margin: 0, whiteSpace: "pre-wrap" }}>{p.goals}</dd>
              {p.team && (
                <>
                  <dt>Team</dt>
                  <dd style={{ margin: 0 }}>{p.team}</dd>
                </>
              )}
              {p.needs && (
                <>
                  <dt>Needs</dt>
                  <dd style={{ margin: 0, whiteSpace: "pre-wrap" }}>{p.needs}</dd>
                </>
              )}
            </dl>
            {p.status === "report_submitted" && (
              <div style={{ margin: "0.9rem 0" }}>
                <p className="field-hint" style={{ marginBottom: "0.5rem" }}>
                  This is exactly how the story will appear on i-gymyouth.org when you publish it ({p.images.length} photo
                  {p.images.length === 1 ? "" : "s"}).
                </p>
                <OutreachStoryPreview
                  title={p.title}
                  startsOn={p.startsOn}
                  place={p.place}
                  audience={p.audience}
                  team={p.team}
                  actualReach={p.actualReach}
                  reportMd={p.reportMd}
                  images={p.images}
                  leaderName={p.leaderName ?? null}
                  chapterCode={p.chapterCode}
                />
              </div>
            )}
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", marginTop: "0.6rem" }}>
              {noteBox(p.id)}
              {p.status === "submitted" ? (
                <button type="button" className="btn btn-primary btn-sm" disabled={busy === p.id} onClick={() => void reviewPlan(p.id, "approve")}>
                  Approve plan
                </button>
              ) : (
                <button type="button" className="btn btn-primary btn-sm" disabled={busy === p.id} onClick={() => void reviewPlan(p.id, "publish")}>
                  Publish as story
                </button>
              )}
              <button type="button" className="btn btn-ghost btn-sm" disabled={busy === p.id} onClick={() => void reviewPlan(p.id, "request_changes")}>
                Request changes
              </button>
            </div>
          </div>
        ))}
      </div>

      )}

      {(show === "all" || show === "outreach") && otherPlans.length > 0 && (
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Other chapter outreach</h3>
          <ul style={{ margin: 0, paddingLeft: "1.1rem", fontSize: "0.9rem" }}>
            {otherPlans.map((p) => (
              <li key={p.id}>
                {p.startsOn} — <strong>{p.title}</strong> · {p.leaderName} · {PLAN_STATUS_LABELS[p.status] || p.status}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
