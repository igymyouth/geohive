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
  canManageAnyEvent as resolveCanManageAnyEvent,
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

  const [tab, setTab] = useState<DashboardTabKey>(visibleTabs[0]?.[0] || "profile");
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

  return (
    <div>
      <div
        className="card"
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "1rem",
          flexWrap: "wrap",
          marginBottom: "1.5rem",
        }}
      >
        <div>
          <span className="eyebrow" style={{ marginBottom: "0.35rem" }}>
            Signed In · {currentUser.roleName || currentUser.role.replace(/_/g, " ")}
            {currentUser.chapterCode ? ` (${currentUser.chapterCode.toUpperCase()})` : ""}
          </span>
          <h2 style={{ margin: 0, fontSize: "1.55rem" }}>{initialUser.displayName}</h2>
          <p className="mono" style={{ margin: 0, fontSize: "0.84rem" }}>
            {initialUser.email}
          </p>
        </div>

        <button type="button" onClick={handleSignOut} className="btn btn-ghost btn-sm">
          Sign Out
        </button>
      </div>

      {banner && (
        <div
          className={`notice ${banner.kind === "ok" ? "notice--ok" : "notice--err"}`}
          style={{ marginBottom: "1.25rem" }}
        >
          {banner.text}
        </div>
      )}

      <div className="dash-tabs">
        {visibleTabs.map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`btn btn-sm ${tab === key ? "btn-primary" : "btn-ghost"}`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="notice" style={{ marginBottom: "1.25rem" }}>
        <strong>Please note:</strong> unsaved changes on this page are discarded when you
        switch dashboard tabs — save your work before leaving the current tab.
      </div>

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
  );
}
