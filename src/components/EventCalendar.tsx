import { useMemo, useState } from "react";
import type { EventRecord } from "../lib/types";

interface Props {
  events: EventRecord[];
  icsHref?: string;
  onSelectEvent?: (ev: EventRecord) => void;
  compact?: boolean;
}

const COMMON_TIMEZONES = [
  "UTC",
  "America/Toronto",
  "America/New_York",
  "America/Los_Angeles",
  "Europe/London",
  "Europe/Berlin",
  "Asia/Kolkata",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Australia/Sydney",
];

function getDatePartsInTz(date: Date, timeZone: string): { year: number; month: number; day: number; time: string } {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(date);
    const get = (type: string) => parts.find((p) => p.type === type)?.value || "00";
    return {
      year: Number(get("year")),
      month: Number(get("month")),
      day: Number(get("day")),
      time: `${get("hour")}:${get("minute")}`,
    };
  } catch {
    return {
      year: date.getUTCFullYear(),
      month: date.getUTCMonth() + 1,
      day: date.getUTCDate(),
      time: `${String(date.getUTCHours()).padStart(2, "0")}:${String(date.getUTCMinutes()).padStart(2, "0")}`,
    };
  }
}

export default function EventCalendar({ events, icsHref = "/api/public/events.ics", onSelectEvent, compact = false }: Props) {
  const browserTz = useMemo(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    } catch {
      return "UTC";
    }
  }, []);

  const initialFocus = useMemo(() => {
    const now = new Date();
    const upcoming = events.find((e) => new Date(e.starts_at).getTime() >= now.getTime());
    const ref = upcoming ? new Date(upcoming.starts_at) : now;
    return { year: ref.getUTCFullYear(), month: ref.getUTCMonth() }; // 0-indexed month
  }, [events]);

  const [cursor, setCursor] = useState(initialFocus);
  const [viewMode, setViewMode] = useState<"month" | "week">("month");
  const [weekAnchor, setWeekAnchor] = useState(() => {
    const upcoming = events.find((e) => new Date(e.starts_at).getTime() >= Date.now());
    const ref = upcoming ? new Date(upcoming.starts_at) : new Date();
    const d = new Date(Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth(), ref.getUTCDate()));
    d.setUTCDate(d.getUTCDate() - d.getUTCDay());
    return d.toISOString();
  });
  const [timeZone, setTimeZone] = useState("UTC");

  const tzOptions = useMemo(() => {
    const set = new Set<string>([browserTz, ...COMMON_TIMEZONES]);
    return Array.from(set);
  }, [browserTz]);

  const monthLabel = useMemo(() => {
    const d = new Date(Date.UTC(cursor.year, cursor.month, 1));
    return new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(d);
  }, [cursor]);

  const cells = useMemo(() => {
    const firstWeekday = new Date(Date.UTC(cursor.year, cursor.month, 1)).getUTCDay();
    const daysInMonth = new Date(Date.UTC(cursor.year, cursor.month + 1, 0)).getUTCDate();
    const list: Array<{ label: string | null; items: Array<{ event: EventRecord; time: string }> }> = [];

    for (let i = 0; i < firstWeekday; i++) {
      list.push({ label: null, items: [] });
    }
    for (let day = 1; day <= daysInMonth; day++) {
      list.push({ label: String(day), items: [] });
    }
    while (list.length % 7 !== 0) {
      list.push({ label: null, items: [] });
    }

    for (const ev of events) {
      const start = new Date(ev.starts_at);
      if (Number.isNaN(start.getTime())) continue;
      const p = getDatePartsInTz(start, timeZone);
      if (p.year === cursor.year && p.month === cursor.month + 1) {
        const idx = firstWeekday + p.day - 1;
        if (list[idx]) {
          list[idx].items.push({ event: ev, time: p.time });
        }
      }
    }
    return list;
  }, [cursor, events, timeZone]);

  const shiftPeriod = (delta: number) => {
    if (viewMode === "week") {
      const d = new Date(weekAnchor);
      d.setUTCDate(d.getUTCDate() + delta * 7);
      setWeekAnchor(d.toISOString());
      return;
    }
    setCursor((prev) => {
      const d = new Date(Date.UTC(prev.year, prev.month + delta, 1));
      return { year: d.getUTCFullYear(), month: d.getUTCMonth() };
    });
  };

  const weekCells = useMemo(() => {
    const start = new Date(weekAnchor);
    const days: Array<{ label: string; year: number; month: number; day: number; items: Array<{ event: EventRecord; time: string }> }> = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(start);
      d.setUTCDate(start.getUTCDate() + i);
      days.push({
        label: new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(d),
        year: d.getUTCFullYear(),
        month: d.getUTCMonth() + 1,
        day: d.getUTCDate(),
        items: [],
      });
    }
    for (const ev of events) {
      const dt = new Date(ev.starts_at);
      if (Number.isNaN(dt.getTime())) continue;
      const p = getDatePartsInTz(dt, timeZone);
      const match = days.find((d) => d.year === p.year && d.month === p.month && d.day === p.day);
      if (match) match.items.push({ event: ev, time: p.time });
    }
    return days;
  }, [weekAnchor, events, timeZone]);

  return (
    <div className="card" style={{ padding: compact ? "1rem" : "1.5rem" }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "0.75rem",
          flexWrap: "wrap",
          marginBottom: "1rem",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "0.45rem", flexWrap: "wrap", maxWidth: "100%" }}>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => shiftPeriod(-1)} aria-label="Previous period">
            &larr;
          </button>
          <strong style={{ fontFamily: "var(--font-display)", fontSize: "1.1rem", minWidth: "120px", textAlign: "center" }}>
            {viewMode === "week"
              ? `Week of ${weekCells[0]?.label || ""}`
              : monthLabel}
          </strong>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => shiftPeriod(1)} aria-label="Next period">
            &rarr;
          </button>
          <div className="seg" role="group" aria-label="Calendar view">
          <button
            type="button"
            className={`btn btn-sm ${viewMode === "month" ? "btn-primary" : "btn-ghost"}`}
            onClick={() => setViewMode("month")}
          >
            Month
          </button>
          <button
            type="button"
            className={`btn btn-sm ${viewMode === "week" ? "btn-primary" : "btn-ghost"}`}
            onClick={() => setViewMode("week")}
          >
            Week
          </button>
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flexWrap: "wrap", maxWidth: "100%" }}>
          <label htmlFor="cal-tz" className="mono" style={{ fontSize: "0.75rem", color: "var(--ink-soft)" }}>
            TZ:
          </label>
          <select
            id="cal-tz"
            value={timeZone}
            onChange={(e) => setTimeZone(e.target.value)}
            style={{
              fontFamily: "var(--font-mono)",
              fontSize: "0.8rem",
              padding: "0.35rem 0.55rem",
              border: "1px solid var(--line-strong)",
              borderRadius: "var(--radius)",
              background: "#fff",
              maxWidth: "100%",
              minWidth: 0,
            }}
          >
            {tzOptions.map((tz) => (
              <option key={tz} value={tz}>
                {tz === browserTz ? `${tz} (Local)` : tz}
              </option>
            ))}
          </select>

          <a href={icsHref} className="btn btn-ghost btn-sm">
            Subscribe (.ics)
          </a>
        </div>
      </div>

      <div className="cal-grid-scroll">
        <div className="cal-grid">
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((wd) => (
          <div
            key={wd}
            className="mono"
            style={{
              padding: "0.4rem 0.5rem",
              fontSize: "0.72rem",
              textTransform: "uppercase",
              background: "var(--stone)",
              borderRight: "1px solid var(--line)",
              borderBottom: "1px solid var(--line)",
              color: "var(--ink-soft)",
            }}
          >
            {wd}
          </div>
        ))}

        {(viewMode === "week" ? weekCells : cells).map((cell, idx) => (
          <div
            key={idx}
            style={{
              minHeight: compact ? "82px" : "104px",
              padding: "0.38rem",
              background: cell.label ? "var(--paper)" : "rgba(43, 29, 18, 0.03)",
              borderRight: "1px solid var(--line)",
              borderBottom: "1px solid var(--line)",
              display: "flex",
              flexDirection: "column",
              gap: "0.28rem",
            }}
          >
            {cell.label && (
              <span className="mono" style={{ fontSize: "0.75rem", color: "var(--ink-soft)" }}>
                {cell.label}
              </span>
            )}
            {cell.items.map(({ event, time }) =>
              onSelectEvent ? (
                <button
                  key={event.id}
                  type="button"
                  onClick={() => onSelectEvent(event)}
                  title={`${time} · ${event.title}`}
                  style={{
                    textAlign: "left",
                    border: "1px solid rgba(176, 78, 23, 0.35)",
                    background: event.published ? "var(--orange-pale)" : "var(--yellow-pale)",
                    color: "var(--ink)",
                    borderRadius: "2px",
                    padding: "0.2rem 0.35rem",
                    fontSize: "0.74rem",
                    cursor: "pointer",
                    lineHeight: 1.25,
                  }}
                >
                  <strong className="mono" style={{ fontSize: "0.68rem", color: "var(--rust)" }}>
                    {time}
                  </strong>{" "}
                  {event.title}
                </button>
              ) : (
                <a
                  key={event.id}
                  href={`/events/${event.slug}`}
                  title={`${time} · ${event.title}`}
                  style={{
                    display: "block",
                    textDecoration: "none",
                    border: "1px solid rgba(176, 78, 23, 0.35)",
                    background: "var(--orange-pale)",
                    color: "var(--ink)",
                    borderRadius: "2px",
                    padding: "0.2rem 0.35rem",
                    fontSize: "0.74rem",
                    lineHeight: 1.25,
                  }}
                >
                  <strong className="mono" style={{ fontSize: "0.68rem", color: "var(--rust)" }}>
                    {time}
                  </strong>{" "}
                  {event.title}
                </a>
              ),
            )}
          </div>
        ))}
        </div>
      </div>
    </div>
  );
}
