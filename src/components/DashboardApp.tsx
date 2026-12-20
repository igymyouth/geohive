import { useCallback, useEffect, useState } from "react";
import { signOutGeoHive } from "../lib/firebase-client";
import EventsPanel from "./EventsPanel";
import ChaptersPanel from "./ChaptersPanel";
import GeoMapsPanel from "./GeoMapsPanel";
import TlmManagerPanel from "./TlmManagerPanel";
import ApplicationsBridgePanel from "./ApplicationsBridgePanel";
import MediaLibraryPanel from "./MediaLibraryPanel";
import MemberProfilePanel from "./MemberProfilePanel";
import OutreachPlannerPanel from "./OutreachPlannerPanel";
import LeaderReviewsPanel from "./LeaderReviewsPanel";
import FinancePanel from "./FinancePanel";
import RbacRolesPanel from "./RbacRolesPanel";
import EmailPanel from "./EmailPanel";
import ConfigsPanel from "./ConfigsPanel";
import DeploysPanel from "./DeploysPanel";
import LinksPanel from "./LinksPanel";
import OverviewPanel from "./OverviewPanel";
import TabIcon from "./TabIcon";
import { isCoreAdmin as checkCoreAdmin, getEffectiveBaseRole, hasAllChapterScope, resolveUserCapabilities } from "../lib/rbac";
import { guideForRole } from "../lib/guides";
import { friendlyMessage } from "../lib/friendly-messages";
import {
  TAB_META,
  canManageAnyEvent as resolveCanManageAnyEvent,
  dashboardTabsWithOverview,
  groupDashboardTabs,
  visibleTabsForUser,
  type DashboardTabKey,
} from "../lib/dashboard-tabs";
import type { EventRecord, FeatureMap, SessionUser } from "../lib/types";

interface Props {
  initialUser: SessionUser;
}

export default function DashboardApp({ initialUser }: Props) {
  const [currentUser, setCurrentUser] = useState<SessionUser>(initialUser);
  const [liveCaps, setLiveCaps] = useState<FeatureMap>(
    () => initialUser.capabilities ?? resolveUserCapabilities(initialUser),
  );
  const isCoreAdmin = checkCoreAdmin(currentUser);
  const caps = liveCaps;
  const canManageAnyEvent = resolveCanManageAnyEvent(currentUser, caps);
  // Overview is always first; the rest follow the person's capabilities.
  const visibleTabs = dashboardTabsWithOverview(visibleTabsForUser(currentUser, caps));

  const groups = groupDashboardTabs(visibleTabs);
  const [tab, setTabState] = useState<DashboardTabKey>("overview");

  // Count for the badge on Reviews in the index.
  const [reviewCount, setReviewCount] = useState(0);
  const canReview = visibleTabs.some(([k]) => k === "reviews");
  const refreshReviewCount = useCallback(async () => {
    if (!canReview) return;
    const get = (u: string) => fetch(u).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
    const [a, p, o] = (await Promise.all([
      get("/api/access-requests"),
      get("/api/members/reviews"),
      get("/api/outreach-plans?scope=review"),
    ])) as Array<{ requests?: unknown[]; reviews?: unknown[]; plans?: Array<{ status: string }> }>;
    setReviewCount(
      (a.requests?.length || 0) +
        (p.reviews?.length || 0) +
        (o.plans || []).filter((x) => x.status === "submitted" || x.status === "report_submitted").length,
    );
  }, [canReview]);
  useEffect(() => {
    void refreshReviewCount();
  }, [refreshReviewCount, tab]);
  const activeLabel = visibleTabs.find(([k]) => k === tab)?.[1] || "";

  // The open tab lives in the URL hash (/dashboard#reviews), so emails and
  // bookmarks can link straight to it and Back/Forward move between tabs.
  useEffect(() => {
    const fromHash = () => {
      const key = window.location.hash.replace(/^#/, "") as DashboardTabKey;
      if (visibleTabs.some(([k]) => k === key)) setTabState(key);
    };
    fromHash();
    window.addEventListener("hashchange", fromHash);
    return () => window.removeEventListener("hashchange", fromHash);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleTabs.map(([k]) => k).join(",")]);

  // On phones the index is one scrolling row: keep the open section in view.
  useEffect(() => {
    const el = document.querySelector<HTMLElement>(`.dash-index a[href="#${tab}"]`);
    const row = el?.closest("nav");
    if (el && row && row.scrollWidth > row.clientWidth) {
      row.scrollTo({ left: el.offsetLeft - row.clientWidth / 2 + el.clientWidth / 2, behavior: "smooth" });
    }
  }, [tab]);

  const setTab = (key: DashboardTabKey) => {
    setTabState(key);
    setBannerState(null);
    if (window.location.hash !== `#${key}`) window.history.pushState(null, "", `#${key}`);
  };
  const [banner, setBannerState] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  // Every panel reports through this, so server errors like "Forbidden" are
  // shown in everyday words (see friendly-messages.ts).
  const setBanner = useCallback((b: { kind: "ok" | "err"; text: string } | null) => {
    setBannerState(b && b.kind === "err" ? { ...b, text: friendlyMessage(b.text) } : b);
  }, []);

  // "Start here" guide: shown until the person hides it (remembered per role
  // in this browser). null = not read yet, so it never flashes on and off.
  const baseRole = getEffectiveBaseRole(currentUser);
  const guide = guideForRole(baseRole, visibleTabs.map(([k]) => k));
  const guideKey = `geohive.guide.hidden.${baseRole}`;
  const [guideOpen, setGuideOpen] = useState<boolean | null>(null);
  useEffect(() => {
    try {
      setGuideOpen(window.localStorage.getItem(guideKey) !== "1");
    } catch {
      setGuideOpen(true);
    }
  }, [guideKey]);
  const toggleGuide = (open: boolean) => {
    setGuideOpen(open);
    try {
      if (open) window.localStorage.removeItem(guideKey);
      else window.localStorage.setItem(guideKey, "1");
    } catch {
      // Private browsing: the choice just isn't remembered.
    }
  };

  // Events state
  const [events, setEvents] = useState<EventRecord[]>([]);
  const loadEvents = useCallback(async () => {
    const res = await fetch("/api/events");
    if (res.ok) {
      const data = (await res.json()) as { events: EventRecord[] };
      setEvents(data.events || []);
    }
  }, []);

  const refreshMe = useCallback(async () => {
    const res = await fetch("/api/auth/me");
    if (res.ok) {
      const data = (await res.json()) as { user: SessionUser | null };
      if (data.user) {
        setCurrentUser(data.user);
        setLiveCaps(data.user.capabilities ?? resolveUserCapabilities(data.user));
      }
    }
  }, []);

  useEffect(() => {
    if (caps.events) loadEvents();
  }, [caps.events, loadEvents]);

  const handleSignOut = async () => {
    await signOutGeoHive();
    window.location.href = "/login";
  };

  const roleLabel = currentUser.roleName || currentUser.role.replace(/_/g, " ");

  return (
    <div className="dash-shell">
      <aside className="dash-index" aria-label="Dashboard sections">
        <nav>
          {groups.map((g) => (
            <div key={g.group} className="dash-index-group">
              <p className="dash-index-label">{g.label}</p>
              <ul>
                {g.tabs.map(([key, label]) => (
                  <li key={key}>
                    <a
                      href={`#${key}`}
                      aria-current={tab === key ? "page" : undefined}
                      onClick={(e) => {
                        e.preventDefault();
                        setTab(key);
                      }}
                    >
                      <TabIcon tab={key} />
                      <span className="dash-index-text">{label}</span>
                      {key === "reviews" && reviewCount > 0 && (
                        <span className="dash-badge" aria-label={`${reviewCount} waiting`}>
                          {reviewCount}
                        </span>
                      )}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>

        <div className="dash-index-help">
          <p className="dash-index-label">Need help?</p>
          <a className="dash-help-item" href="/help" target="_blank" rel="noopener">
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
              <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="1.6" />
              <path d="M9.6 9.3a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.2-2.4 3.6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              <circle cx="12" cy="17" r="1" fill="currentColor" />
            </svg>
            <span>Help &amp; guides</span>
          </a>
          {guideOpen === false && guide.steps.length > 0 && (
            <button type="button" className="dash-help-item" onClick={() => { toggleGuide(true); setTab("overview"); }}>
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
                <path d="M5 4h10l4 4v12H5z M15 4v4h4 M8.5 12h7 M8.5 16h5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" />
              </svg>
              <span>Show the Start here guide</span>
            </button>
          )}
        </div>

        <div className="dash-index-user">
          <p className="dash-index-label">Signed in</p>
          <strong>{initialUser.displayName}</strong>
          <span className="mono dash-index-email">{initialUser.email}</span>
          <span className="tag">
            {baseRole === "chapter_coordinator" && !currentUser.chapterCode
              ? "Coordinator · All chapters"
              : `${roleLabel}${currentUser.chapterCode ? ` · ${currentUser.chapterCode.toUpperCase()}` : ""}`}
          </span>
          <button type="button" onClick={handleSignOut} className="btn btn-ghost btn-sm">
            Sign Out
          </button>
        </div>
      </aside>

      <div className="dash-main">
        {tab === "overview" && guideOpen && guide.steps.length > 0 && (
          <section className="dash-guide" aria-labelledby="dash-guide-title">
            <div className="dash-guide-head">
              <div>
                <span className="eyebrow">New here?</span>
                <h2 id="dash-guide-title">{guide.heading}</h2>
                <p>{guide.intro}</p>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => toggleGuide(false)}>
                Hide this
              </button>
            </div>
            <ol className="dash-guide-steps">
              {guide.steps.map((s, i) => (
                <li key={s.title}>
                  <span className="dash-guide-num" aria-hidden="true">
                    {i + 1}
                  </span>
                  <div>
                    <strong>{s.title}</strong>
                    <p>{s.text}</p>
                    {s.tab && s.tab !== tab && (
                      <a
                        href={`#${s.tab}`}
                        onClick={(e) => {
                          e.preventDefault();
                          setTab(s.tab as DashboardTabKey);
                        }}
                      >
                        Open {visibleTabs.find(([k]) => k === s.tab)?.[1]} &rarr;
                      </a>
                    )}
                  </div>
                </li>
              ))}
            </ol>
            <p className="dash-guide-foot">
              More detail in <a href="/help" target="_blank" rel="noopener">Help &amp; how-tos</a>. You can bring
              this box back from the menu.
            </p>
          </section>
        )}

        <header className="dash-panel-head">
          <span className="eyebrow">{TAB_META[tab] ? groups.find((g) => g.group === TAB_META[tab].group)?.label : "GeoHive"}</span>
          <h2>{activeLabel}</h2>
          {TAB_META[tab] && <p>{TAB_META[tab].blurb}</p>}
          <div className="dash-panel-meta">
          {TAB_META[tab]?.steps.length > 0 && (
            <details className="dash-howto">
              <summary>How this works</summary>
              <ol>
                {TAB_META[tab].steps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            </details>
          )}
          <p className="dash-panel-hint">Save before switching sections: unsaved changes are not kept.</p>
          </div>
        </header>

        {banner && (
          <div
            className={`notice ${banner.kind === "ok" ? "notice--ok" : "notice--err"}`}
            style={{ marginBottom: "1.25rem" }}
            role="status"
          >
            {banner.text}
          </div>
        )}

      {tab === "events" && caps.events && canManageAnyEvent && (
        <EventsPanel
          initialUser={initialUser}
          isCoreAdmin={isCoreAdmin || hasAllChapterScope(currentUser)}
          canManageAnyEvent={canManageAnyEvent}
          events={events}
          onEventsReload={loadEvents}
          onBanner={setBanner}
        />
      )}

      {tab === "overview" && (
        <OverviewPanel user={currentUser} visible={visibleTabs.map(([k]) => k)} onOpen={setTab} />
      )}

      {tab === "configs" && <ConfigsPanel isCoreAdmin={isCoreAdmin} onBanner={setBanner} />}

      {tab === "deploys" && (
        <DeploysPanel
          initialUser={initialUser}
          isCoreAdmin={isCoreAdmin}
          canManageAnyEvent={canManageAnyEvent}
          onBanner={setBanner}
        />
      )}

      {tab === "users" && caps.roles && (
        <RbacRolesPanel initialUser={currentUser} onBanner={setBanner} onAuthRefresh={refreshMe} />
      )}

      {tab === "emails" && isCoreAdmin && <EmailPanel onBanner={setBanner} />}

      {tab === "chapters" && caps.cms && (
        <ChaptersPanel user={currentUser} onBanner={setBanner} />
      )}

      {tab === "reviews" && caps.cms && (
        <LeaderReviewsPanel user={currentUser} onBanner={setBanner} />
      )}

      {tab === "geomaps" && caps.cms && (
        <GeoMapsPanel user={currentUser} onBanner={setBanner} />
      )}

      {tab === "links" && caps.links && (
        <LinksPanel user={currentUser} onBanner={setBanner} />
      )}

      {tab === "tlm" && caps.tlm && canManageAnyEvent && (
        <TlmManagerPanel user={currentUser} events={events} onBanner={setBanner} />
      )}

      {tab === "media" && caps.media && (
        <MediaLibraryPanel user={currentUser} onBanner={setBanner} />
      )}

      {tab === "expenses" && caps.expenses && (
        <FinancePanel user={currentUser} onBanner={setBanner} />
      )}

      {tab === "igymweb" && caps.applications && (
        <ApplicationsBridgePanel user={currentUser} onBanner={setBanner} />
      )}

      {tab === "profile" && caps.profile && (
        <MemberProfilePanel user={currentUser} onBanner={setBanner} />
      )}

      {tab === "outreach" && caps.profile && (
        <OutreachPlannerPanel user={currentUser} onBanner={setBanner} />
      )}
      </div>
    </div>
  );
}
