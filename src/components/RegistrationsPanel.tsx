import type { EventRecord, RegistrationRecord } from "../lib/types";

interface Props {
  selectedEvent: EventRecord;
  registrations: RegistrationRecord[];
  bcAudience: "confirmed" | "all_active" | "waitlisted";
  setBcAudience: (v: "confirmed" | "all_active" | "waitlisted") => void;
  bcSubject: string;
  setBcSubject: (v: string) => void;
  bcMessageMd: string;
  setBcMessageMd: (v: string) => void;
  bcSending: boolean;
  onExportCsv: () => void;
  onTriage: (reg: RegistrationRecord, patch: { status?: RegistrationRecord["status"]; resendPass?: boolean }) => void;
  onBroadcast: (e: React.SyntheticEvent<HTMLFormElement>) => void;
}

export default function RegistrationsPanel(props: Props) {
  const {
    selectedEvent, registrations,
    bcAudience, setBcAudience, bcSubject, setBcSubject, bcMessageMd, setBcMessageMd, bcSending,
    onExportCsv, onTriage, onBroadcast,
  } = props;

  return (
              <div style={{ marginTop: "1.5rem" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
                  <h4 style={{ margin: 0 }}>Registrations: {selectedEvent.title}</h4>
                  <button type="button" onClick={onExportCsv} className="btn btn-ghost btn-sm">
                    Export CSV
                  </button>
                </div>
                <div className="table-wrap" style={{ marginTop: "0.75rem" }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Participant</th>
                        <th>Status</th>
                        <th>Ticket / Email</th>
                        <th>Triage</th>
                      </tr>
                    </thead>
                    <tbody>
                      {registrations.length === 0 ? (
                        <tr>
                          <td colSpan={4}>No registrations yet.</td>
                        </tr>
                      ) : (
                        registrations.map((r) => (
                          <tr key={r.id}>
                            <td>
                              <strong>{r.full_name}</strong>
                              <div className="mono" style={{ fontSize: "0.78rem" }}>{r.email}</div>
                            </td>
                            <td>
                              <span
                                className={`tag ${
                                  r.status === "confirmed" || r.status === "checked_in"
                                    ? "tag--ok"
                                    : r.status === "cancelled"
                                      ? "tag--err"
                                      : "tag--warn"
                                }`}
                              >
                                {r.status}
                              </span>
                            </td>
                            <td className="mono" style={{ fontSize: "0.76rem" }}>
                              {r.ticket_code}
                              <div>
                                {r.email_delivery_status}
                                {r.email_provider_used ? ` (${r.email_provider_used})` : ""}
                              </div>
                            </td>
                            <td>
                              <div style={{ display: "flex", gap: "0.3rem", flexWrap: "wrap" }}>
                                {r.status !== "confirmed" && (
                                  <button
                                    type="button"
                                    className="btn btn-ghost btn-sm"
                                    onClick={() => onTriage(r, { status: "confirmed" })}
                                  >
                                    Confirm
                                  </button>
                                )}
                                {r.status !== "checked_in" && (
                                  <button
                                    type="button"
                                    className="btn btn-ghost btn-sm"
                                    onClick={() => onTriage(r, { status: "checked_in" })}
                                  >
                                    Check In
                                  </button>
                                )}
                                {r.status !== "cancelled" && (
                                  <button
                                    type="button"
                                    className="btn btn-ghost btn-sm"
                                    onClick={() => onTriage(r, { status: "cancelled" })}
                                  >
                                    Cancel
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm"
                                  onClick={() => onTriage(r, { resendPass: true })}
                                >
                                  Resend Pass
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                <form onSubmit={onBroadcast} className="card" style={{ marginTop: "1rem", background: "var(--stone)" }}>
                  <h4 style={{ marginTop: 0 }}>Broadcast Update / Reminder Email</h4>
                  <p style={{ fontSize: "0.84rem" }}>
                    Queued in Email Oracle for Core Admin approval, then routed via Brevo / Resend (
                    <code>mode=&quot;broadcast&quot;</code>) to protect <code>igymyouth@gmail.com</code> from
                    bulk limits. Requires the <code>email</code> capability (RBAC &amp; Roles).
                  </p>
                  <div className="grid-2">
                    <div className="field">
                      <label htmlFor="bc-aud">Audience</label>
                      <select
                        id="bc-aud"
                        value={bcAudience}
                        onChange={(e) => setBcAudience(e.target.value as "confirmed" | "all_active" | "waitlisted")}
                      >
                        <option value="confirmed">Confirmed &amp; Checked-In</option>
                        <option value="all_active">All Active (incl. Waitlist/Pending)</option>
                        <option value="waitlisted">Waitlisted Only</option>
                      </select>
                    </div>
                    <div className="field">
                      <label htmlFor="bc-sub">Subject *</label>
                      <input
                        id="bc-sub"
                        required
                        value={bcSubject}
                        onChange={(e) => setBcSubject(e.target.value)}
                        placeholder="Joining link & pre-reading"
                      />
                    </div>
                  </div>
                  <div className="field">
                    <label htmlFor="bc-msg">Message (Markdown) *</label>
                    <textarea
                      id="bc-msg"
                      required
                      value={bcMessageMd}
                      onChange={(e) => setBcMessageMd(e.target.value)}
                      placeholder="Session link, schedule reminders, or prep notes..."
                    />
                  </div>
                  <button type="submit" className="btn btn-primary btn-sm" disabled={bcSending}>
                    {bcSending ? "Queueing..." : "Queue Broadcast for Approval"}
                  </button>
                </form>
              </div>
  );
}
