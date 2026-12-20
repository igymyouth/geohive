import EventCalendar from "./EventCalendar";
import type { EventRecord, SessionUser } from "../lib/types";

interface Props {
  initialUser: SessionUser;
  isCoreAdmin: boolean;
  events: EventRecord[];
  eventsView: "list" | "calendar";
  setEventsView: (v: "list" | "calendar") => void;
  onEditEvent: (ev: EventRecord) => void;
  onTogglePublish: (ev: EventRecord) => void;
  onToggleRegistration: (ev: EventRecord) => void;
  onInspectRegistrations: (ev: EventRecord) => void;
  children?: React.ReactNode;
}

export default function EventsListCard(props: Props) {
  const {
    initialUser, isCoreAdmin, events, eventsView, setEventsView,
    onEditEvent, onTogglePublish, onToggleRegistration, onInspectRegistrations, children,
  } = props;

  return (
          <div className="card">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", flexWrap: "wrap", marginBottom: "1rem" }}>
              <h3 style={{ margin: 0 }}>Events ({events.length})</h3>
              <div className="seg" role="group" aria-label="View">
                <button
                  type="button"
                  onClick={() => setEventsView("list")}
                  className={`btn btn-sm ${eventsView === "list" ? "btn-primary" : "btn-ghost"}`}
                >
                  List
                </button>
                <button
                  type="button"
                  onClick={() => setEventsView("calendar")}
                  className={`btn btn-sm ${eventsView === "calendar" ? "btn-primary" : "btn-ghost"}`}
                >
                  Calendar
                </button>
              </div>
            </div>

            {eventsView === "calendar" ? (
              <EventCalendar
                events={events}
                compact={true}
                onSelectEvent={(ev) => {
                  if (isCoreAdmin || (initialUser.chapterCode && ev.chapter_code === initialUser.chapterCode)) {
                    onEditEvent(ev);
                  }
                  onInspectRegistrations(ev);
                }}
              />
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Event</th>
                      <th>Status</th>
                      <th>Seats</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {events.map((ev) => (
                      <tr key={ev.id}>
                        <td>
                          <strong>{ev.title}</strong>
                          <div className="mono" style={{ fontSize: "0.78rem", color: "var(--ink-soft)" }}>
                            /{ev.slug} · {ev.chapter_code ? ev.chapter_code.toUpperCase() : "GLOBAL"}
                          </div>
                        </td>
                        <td>
                          <span className={`tag ${ev.published ? "tag--ok" : "tag--warn"}`}>
                            {ev.published ? "published" : "draft"}
                          </span>
                          {ev.registration_required === 0 && (
                            <span className="tag" style={{ marginLeft: "0.35rem" }}>
                              no reg
                            </span>
                          )}
                        </td>
                        <td className="mono">
                          {ev.registration_required === 0
                            ? "No reg"
                            : ev.capacity
                              ? `${ev.registered_count}/${ev.capacity}`
                              : ev.registered_count}
                        </td>
                        <td>
                          <div style={{ display: "flex", gap: "0.4rem", flexWrap: "wrap" }}>
                            <a href={`/events/${ev.slug}`} className="btn btn-ghost btn-sm">
                              View
                            </a>
                            {(isCoreAdmin || (initialUser.chapterCode && ev.chapter_code === initialUser.chapterCode)) && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => onEditEvent(ev)}
                                  className="btn btn-ghost btn-sm"
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onTogglePublish(ev)}
                                  className="btn btn-ghost btn-sm"
                                >
                                  {ev.published ? "Unpublish" : "Publish"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onToggleRegistration(ev)}
                                  className="btn btn-ghost btn-sm"
                                >
                                  {ev.registration_required === 0 ? "Open sign-ups" : "Close sign-ups"}
                                </button>
                                {(ev.registration_required !== 0 || ev.registered_count > 0) && (
                                  <button
                                    type="button"
                                    onClick={() => onInspectRegistrations(ev)}
                                    className="btn btn-primary btn-sm"
                                  >
                                    Registrations
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

      {children}
    </div>
  );
}
