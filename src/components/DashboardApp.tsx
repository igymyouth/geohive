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
import { isCoreAdmin as checkCoreAdmin, resolveUserCapabilities } from "../lib/rbac";
import {
  TAB_META,
  canManageAnyEvent as resolveCanManageAnyEvent,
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
  const visibleTabs = visibleTabsForUser(currentUser, caps);

  const groups = groupDashboardTabs(visibleTabs);
  const firstTab = groups[0]?.tabs[0]?.[0] || "profile";
  const [tab, setTabState] = useState<DashboardTabKey>(firstTab);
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
    setBanner(null);
    if (window.location.hash !== `#${key}`) window.history.pushState(null, "", `#${key}`);
  };
  const [banner, setBanner] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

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
                      {label}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>

        <div className="dash-index-user">
          <p className="dash-index-label">Signed in</p>
          <strong>{initialUser.displayName}</strong>
          <span className="mono dash-index-email">{initialUser.email}</span>
          <span className="tag">
            {roleLabel}
            {currentUser.chapterCode ? ` · ${currentUser.chapterCode.toUpperCase()}` : ""}
          </span>
          <button type="button" onClick={handleSignOut} className="btn btn-ghost btn-sm">
            Sign Out
          </button>
        </div>
      </aside>

      <div className="dash-main">
        <header className="dash-panel-head">
          <span className="eyebrow">{TAB_META[tab] ? groups.find((g) => g.group === TAB_META[tab].group)?.label : "GeoHive"}</span>
          <h2>{activeLabel}</h2>
          {TAB_META[tab] && <p>{TAB_META[tab].blurb}</p>}
          <p className="dash-panel-hint">Save before switching sections: unsaved changes are not kept.</p>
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
          isCoreAdmin={isCoreAdmin}
          canManageAnyEvent={canManageAnyEvent}
          events={events}
          onEventsReload={loadEvents}
          onBanner={setBanner}
        />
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
