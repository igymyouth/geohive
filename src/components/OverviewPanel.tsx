import { useEffect, useState } from "react";
import type { DashboardTabKey } from "../lib/dashboard-tabs";
import {
  attentionItems,
  overviewStats,
  quickActions,
  type OverviewEvent,
  type OverviewInput,
  type OverviewPlan,
} from "../lib/overview";
import { getEffectiveBaseRole } from "../lib/rbac";
import type { SessionUser } from "../lib/types";

interface Props {
  user: SessionUser;
  visible: DashboardTabKey[];
  onOpen: (tab: DashboardTabKey) => void;
}

async function getJson<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export default function OverviewPanel({ user, visible, onOpen }: Props) {
  // Only plain members are expected to have a youth-leader entry of their own.
  const isMember = getEffectiveBaseRole(user) === "member";
  const [input, setInput] = useState<OverviewInput | null>(null);
  const has = (t: DashboardTabKey) => visible.includes(t);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const today = new Date().toISOString().slice(0, 10);
      const [access, pages, review, mine, me, events, emails] = await Promise.all([
        has("reviews") ? getJson<{ requests?: unknown[] }>("/api/access-requests") : null,
        has("reviews") ? getJson<{ reviews?: unknown[] }>("/api/members/reviews") : null,
        has("reviews") ? getJson<{ plans?: OverviewPlan[] }>("/api/outreach-plans?scope=review") : null,
        has("outreach") ? getJson<{ plans?: OverviewPlan[]; linked?: boolean }>("/api/outreach-plans?scope=mine") : null,
        has("profile")
          ? getJson<{ profile: unknown; pending: unknown; reviewNote?: string }>("/api/members/me")
          : null,
        has("events") ? getJson<{ events?: OverviewEvent[] }>("/api/events") : null,
        has("emails") ? getJson<{ emails?: unknown[] }>("/api/email/outbox?status=queued&limit=50") : null,
      ]);
      if (cancelled) return;
      setInput({
        today,
        accessRequests: access?.requests?.length ?? null,
        pageEdits: pages?.reviews?.length ?? null,
        reviewPlans: review?.plans ?? null,
        // Admins/coordinators without a leader entry of their own get no "My outreach" noise.
        myPlans: mine && (mine.linked !== false || isMember) ? (mine.plans ?? null) : null,
        myPageLinked: me && isMember ? Boolean(me.profile) : null,
        myPagePending: me ? Boolean(me.pending) : null,
        myPageReturnedNote: me && !me.pending && me.reviewNote ? me.reviewNote : null,
        events: events?.events ?? null,
        queuedEmails: emails?.emails?.length ?? null,
      });
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible.join(",")]);

  const stats = input ? overviewStats(input, visible) : [];
  const items = input ? attentionItems(input) : [];
  const actions = quickActions(visible);

  return (
    <div className="overview">
      {stats.length > 0 && (
        <div className="overview-stats">
          {stats.map((s) => (
            <button key={s.label} type="button" className="overview-stat" onClick={() => onOpen(s.tab)}>
              <span className="overview-stat-label">{s.label}</span>
              <span className="overview-stat-value">{s.value}</span>
              <span className="overview-stat-hint">{s.hint}</span>
            </button>
          ))}
        </div>
      )}

      <div className="overview-grid">
        <section className="card overview-attention" aria-labelledby="ov-attention">
          <h3 id="ov-attention">Needs your attention</h3>
          {!input && <p className="overview-muted">Checking…</p>}
          {input && items.length === 0 && (
            <div className="overview-empty">
              <span className="overview-check" aria-hidden="true">
                ✓
              </span>
              <p>You're all caught up. Nothing is waiting for you right now.</p>
            </div>
          )}
          {items.length > 0 && (
            <ul className="overview-list">
              {items.map((it) => (
                <li key={it.text} className={`overview-item overview-item--${it.tone}`}>
                  <span className="overview-dot" aria-hidden="true" />
                  <span className="overview-text">{it.text}</span>
                  <a
                    href={`#${it.tab}`}
                    onClick={(e) => {
                      e.preventDefault();
                      onOpen(it.tab);
                    }}
                  >
                    Open
                  </a>
                </li>
              ))}
            </ul>
          )}
        </section>

        {actions.length > 0 && (
          <section className="card overview-actions" aria-labelledby="ov-actions">
            <h3 id="ov-actions">Shortcuts</h3>
            <div className="overview-action-list">
              {actions.map((a) => (
                <button key={a.label} type="button" className="overview-action" onClick={() => onOpen(a.tab)}>
                  <span>{a.label}</span>
                  <span aria-hidden="true">&rarr;</span>
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
