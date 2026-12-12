import type { EventRecord, SessionUser } from "../lib/types";

type Setter<T> = React.Dispatch<React.SetStateAction<T>>;

interface Props {
  initialUser: SessionUser;
  isCoreAdmin: boolean;
  editingSlug: string | null;
  evTitle: string;
  setEvTitle: Setter<string>;
  evSlug: string;
  setEvSlug: Setter<string>;
  evType: EventRecord["event_type"];
  setEvType: Setter<EventRecord["event_type"]>;
  evChapter: string;
  setEvChapter: Setter<string>;
  evLocation: string;
  setEvLocation: Setter<string>;
  evIsVirtual: boolean;
  setEvIsVirtual: Setter<boolean>;
  evStartsAt: string;
  setEvStartsAt: Setter<string>;
  evEndsAt: string;
  setEvEndsAt: Setter<string>;
  evTimezone: string;
  setEvTimezone: Setter<string>;
  evRegRequired: boolean;
  setEvRegRequired: Setter<boolean>;
  evRegMode: EventRecord["registration_mode"];
  setEvRegMode: Setter<EventRecord["registration_mode"]>;
  evExternalUrl: string;
  setEvExternalUrl: Setter<string>;
  evCapacity: string;
  setEvCapacity: Setter<string>;
  evSummary: string;
  setEvSummary: Setter<string>;
  evDescriptionMd: string;
  setEvDescriptionMd: Setter<string>;
  evPublished: boolean;
  setEvPublished: Setter<boolean>;
  onSubmit: (e: React.SyntheticEvent<HTMLFormElement>) => void;
  onCancelEdit: () => void;
}

export default function EventFormPanel(props: Props) {
  const {
    initialUser, isCoreAdmin, editingSlug,
    evTitle, setEvTitle, evSlug, setEvSlug, evType, setEvType, evChapter, setEvChapter,
    evLocation, setEvLocation, evIsVirtual, setEvIsVirtual, evStartsAt, setEvStartsAt,
    evEndsAt, setEvEndsAt, evTimezone, setEvTimezone, evRegRequired, setEvRegRequired,
    evRegMode, setEvRegMode, evExternalUrl, setEvExternalUrl, evCapacity, setEvCapacity,
    evSummary, setEvSummary, evDescriptionMd, setEvDescriptionMd, evPublished, setEvPublished,
    onSubmit, onCancelEdit,
  } = props;

  return (
            <form onSubmit={onSubmit} className="card">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
                <h3 style={{ marginTop: 0 }}>
                  {editingSlug ? `Edit Event (/${editingSlug})` : "Schedule New Event"}
                </h3>
                {editingSlug && (
                  <button type="button" onClick={onCancelEdit} className="btn btn-ghost btn-sm">
                    Cancel Edit
                  </button>
                )}
              </div>
              <div className="field">
                <label htmlFor="ev-title">Title *</label>
                <input
                  id="ev-title"
                  required
                  value={evTitle}
                  onChange={(e) => setEvTitle(e.target.value)}
                  placeholder="e.g. Himalayan Field Geology Webinar"
                />
              </div>
              <div className="grid-2">
                <div className="field">
                  <label htmlFor="ev-slug">Slug {editingSlug ? "(locked)" : "(optional)"}</label>
                  <input
                    id="ev-slug"
                    disabled={Boolean(editingSlug)}
                    value={evSlug}
                    onChange={(e) => setEvSlug(e.target.value)}
                    placeholder="auto-from-title"
                  />
                </div>
                <div className="field">
                  <label htmlFor="ev-type">Type</label>
                  <select
                    id="ev-type"
                    value={evType}
                    onChange={(e) => setEvType(e.target.value as EventRecord["event_type"])}
                  >
                    <option value="workshop">Workshop</option>
                    <option value="webinar">Webinar</option>
                    <option value="outreach">Outreach</option>
                    <option value="fieldtrip">Fieldtrip</option>
                    <option value="flagship">Flagship</option>
                  </select>
                </div>
              </div>
              <div className="grid-2">
                <div className="field">
                  <label htmlFor="ev-chapter">Chapter ISO-2 (blank = global)</label>
                  <input
                    id="ev-chapter"
                    value={isCoreAdmin ? evChapter : initialUser.chapterCode || ""}
                    disabled={!isCoreAdmin}
                    onChange={(e) => setEvChapter(e.target.value)}
                    placeholder="in, ca, gb..."
                  />
                </div>
                <div className="field">
                  <label htmlFor="ev-mode">Registration Mode</label>
                  <select
                    id="ev-mode"
                    disabled={!evRegRequired}
                    value={evRegMode}
                    onChange={(e) => setEvRegMode(e.target.value as EventRecord["registration_mode"])}
                  >
                    <option value="open">Open (Auto-confirm)</option>
                    <option value="approval">Approval Required</option>
                    <option value="closed">Closed</option>
                    <option value="external">External Link</option>
                  </select>
                </div>
              </div>
              {evRegMode === "external" && (
                <div className="field">
                  <label htmlFor="ev-external-url">External Registration URL *</label>
                  <input
                    id="ev-external-url"
                    type="url"
                    required
                    value={evExternalUrl}
                    onChange={(e) => setEvExternalUrl(e.target.value)}
                    placeholder="https://example.org/register"
                  />
                  <p style={{ margin: "0.35rem 0 0", fontSize: "0.82rem", color: "var(--ink-soft)" }}>
                    Absolute http(s) URL shown as the registration button on the public event page.
                  </p>
                </div>
              )}
              <div className="grid-2">
                <div className="field">
                  <label htmlFor="ev-start">Starts At *</label>
                  <input
                    id="ev-start"
                    type="datetime-local"
                    required
                    value={evStartsAt}
                    onChange={(e) => setEvStartsAt(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="ev-end">Ends At (optional)</label>
                  <input
                    id="ev-end"
                    type="datetime-local"
                    value={evEndsAt}
                    onChange={(e) => setEvEndsAt(e.target.value)}
                  />
                </div>
              </div>
              <div className="grid-3">
                <div className="field">
                  <label htmlFor="ev-tz">Timezone</label>
                  <input
                    id="ev-tz"
                    value={evTimezone}
                    onChange={(e) => setEvTimezone(e.target.value)}
                    placeholder="UTC"
                  />
                </div>
                <div className="field">
                  <label htmlFor="ev-cap">Capacity</label>
                  <input
                    id="ev-cap"
                    type="number"
                    min={1}
                    disabled={!evRegRequired}
                    value={evCapacity}
                    onChange={(e) => setEvCapacity(e.target.value)}
                    placeholder={evRegRequired ? "Unlimited" : "N/A (no registration)"}
                  />
                </div>
                <div className="field">
                  <label htmlFor="ev-loc">Location</label>
                  <input
                    id="ev-loc"
                    value={evLocation}
                    onChange={(e) => setEvLocation(e.target.value)}
                  />
                </div>
              </div>
              <div className="field">
                <label htmlFor="ev-sum">Summary</label>
                <textarea
                  id="ev-sum"
                  value={evSummary}
                  onChange={(e) => setEvSummary(e.target.value)}
                  placeholder="Short description shown on the public event directory"
                />
              </div>
              <div className="field">
                <label htmlFor="ev-desc">Detailed Description (Markdown)</label>
                <textarea
                  id="ev-desc"
                  value={evDescriptionMd}
                  onChange={(e) => setEvDescriptionMd(e.target.value)}
                  placeholder="Schedule agenda, speakers, prerequisites (- bullet lists supported)"
                />
              </div>
              <div style={{ display: "flex", gap: "1.25rem", flexWrap: "wrap", marginBottom: "1rem" }}>
                <label style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
                  <input
                    type="checkbox"
                    checked={evRegRequired}
                    onChange={(e) => {
                      setEvRegRequired(e.target.checked);
                      // Registration mode is inert without registration, so never keep
                      // an `external` mode that would demand a URL the event can't use.
                      if (!e.target.checked) setEvRegMode("open");
                    }}
                  />
                  Require registration
                </label>
                <label style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
                  <input
                    type="checkbox"
                    checked={evIsVirtual}
                    onChange={(e) => setEvIsVirtual(e.target.checked)}
                  />
                  Virtual event
                </label>
                <label style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
                  <input
                    type="checkbox"
                    checked={evPublished}
                    onChange={(e) => setEvPublished(e.target.checked)}
                  />
                  Published to /events
                </label>
              </div>
              <button type="submit" className="btn btn-primary">
                {editingSlug ? "Save Event Changes" : "Create Event"}
              </button>
            </form>
  );
}
