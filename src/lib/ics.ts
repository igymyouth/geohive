import type { EventRecord } from "./types";

export function formatIcsUtc(isoOrDate: string | Date): string {
  const d = typeof isoOrDate === "string" ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(d.getTime())) {
    throw new Error(`Invalid date for ICS: ${String(isoOrDate)}`);
  }
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}` +
    `T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`
  );
}

export function escapeIcsText(input: string): string {
  return input
    .replace(/\\/g, "\\\\")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

export function foldIcsLine(line: string): string {
  // RFC 5545: fold lines longer than 75 octets using CRLF + single space.
  // Folding is byte-aware: never split a multi-byte UTF-8 sequence.
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const bytes = encoder.encode(line);
  if (bytes.length <= 75) return line;
  const parts: string[] = [];
  let start = 0;
  let first = true;
  while (start < bytes.length) {
    const limit = first ? 75 : 74;
    let end = Math.min(start + limit, bytes.length);
    // Back off while the next byte is a UTF-8 continuation byte so the
    // character is not split across the fold.
    while (end > start && end < bytes.length && (bytes[end] & 0xc0) === 0x80) {
      end -= 1;
    }
    parts.push((first ? "" : " ") + decoder.decode(bytes.slice(start, end)));
    start = end;
    first = false;
  }
  return parts.join("\r\n");
}

export function buildEventVEvent(event: EventRecord, origin: string): string {
  const start = new Date(event.starts_at);
  const end = event.ends_at ? new Date(event.ends_at) : new Date(start.getTime() + 60 * 60 * 1000);
  const dtStamp = formatIcsUtc(event.updated_at || event.created_at || new Date());
  const eventUrl = `${origin.replace(/\/$/, "")}/events/${encodeURIComponent(event.slug)}`;
  const description = [event.summary, event.description_md, `Event page: ${eventUrl}`]
    .filter(Boolean)
    .join("\n\n");

  const lines = [
    "BEGIN:VEVENT",
    `UID:${event.id}@geohive.i-gymyouth.org`,
    `DTSTAMP:${dtStamp}`,
    `DTSTART:${formatIcsUtc(start)}`,
    `DTEND:${formatIcsUtc(end)}`,
    `SUMMARY:${escapeIcsText(event.title)}`,
    `LOCATION:${escapeIcsText(event.location_text || "Online")}`,
    `DESCRIPTION:${escapeIcsText(description)}`,
    `URL:${eventUrl}`,
    "STATUS:CONFIRMED",
    "END:VEVENT",
  ];

  return lines.map(foldIcsLine).join("\r\n");
}

export function buildCalendarIcs(
  events: EventRecord[],
  origin: string,
  calendarName = "I-GYM GeoHive Events",
): string {
  const header = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//I-GYM//GeoHive Event Hub//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeIcsText(calendarName)}`,
    "X-WR-TIMEZONE:UTC",
  ].map(foldIcsLine);

  const body = events.map((ev) => buildEventVEvent(ev, origin));
  return [...header, ...body, "END:VCALENDAR", ""].join("\r\n");
}
