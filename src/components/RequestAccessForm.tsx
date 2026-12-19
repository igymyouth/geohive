import { useEffect, useState } from "react";
import { getCurrentFirebaseProfile, getCurrentIdToken, signOutGeoHive } from "../lib/firebase-client";

interface ChapterOption {
  code: string;
  name: string;
}
interface MemberOption {
  id: string;
  fullName: string;
  roleTitle: string;
}

interface Props {
  onCancel: () => void;
}

/** Shown after a verified sign-in that is not on the GeoHive roster yet. */
export default function RequestAccessForm({ onCancel }: Props) {
  const profile = getCurrentFirebaseProfile();
  const [chapters, setChapters] = useState<ChapterOption[]>([]);
  const [members, setMembers] = useState<MemberOption[]>([]);
  const [chapterCode, setChapterCode] = useState("");
  const [memberId, setMemberId] = useState("new");
  const [fullName, setFullName] = useState(profile?.name || "");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sentTo, setSentTo] = useState("");

  useEffect(() => {
    void fetch("/api/access-requests/options")
      .then((r) => r.json() as Promise<Record<string, unknown>>)
      .then((d: { chapters?: ChapterOption[] } & Record<string, unknown>) => setChapters(d.chapters || []))
      .catch(() => setChapters([]));
  }, []);

  useEffect(() => {
    setMemberId("new");
    setMembers([]);
    if (!chapterCode) return;
    void fetch(`/api/access-requests/options?chapter=${encodeURIComponent(chapterCode)}`)
      .then((r) => r.json() as Promise<Record<string, unknown>>)
      .then((d: { members?: MemberOption[] } & Record<string, unknown>) => setMembers(d.members || []))
      .catch(() => setMembers([]));
  }, [chapterCode]);

  async function submit(e: React.SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const idToken = await getCurrentIdToken();
      if (!idToken) {
        setError("Your sign-in expired. Sign in again.");
        return;
      }
      const res = await fetch("/api/access-requests", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ idToken, fullName, chapterCode, memberId, message }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; chapterName?: string };
      if (!res.ok) {
        setError(data.error || "Could not send your request.");
        return;
      }
      setSentTo(data.chapterName || "your chapter");
      await signOutGeoHive();
    } finally {
      setBusy(false);
    }
  }

  if (sentTo) {
    return (
      <div className="card" style={{ maxWidth: "460px", marginInline: "auto" }}>
        <span className="eyebrow">Request sent</span>
        <h2 style={{ fontSize: "1.5rem" }}>Thanks, {fullName.split(" ")[0]}!</h2>
        <p>
          Your request went to the {sentTo} chapter coordinators. Once they approve it you'll get an email, and you can
          sign in here with the same account{profile?.email ? ` (${profile.email})` : ""}.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="card" style={{ maxWidth: "460px", marginInline: "auto" }}>
      <span className="eyebrow">Request access</span>
      <h2 style={{ fontSize: "1.5rem" }}>You're not on GeoHive yet</h2>
      <p style={{ fontSize: "0.93rem" }}>
        Ask your chapter to let you in. A coordinator checks every request before you can use the dashboard.
        {profile?.email ? (
          <>
            {" "}
            Signed in as <code>{profile.email}</code>.
          </>
        ) : null}
      </p>

      {error && (
        <div className="notice notice--err" style={{ marginBottom: "1rem" }}>
          {error}
        </div>
      )}

      <div className="field">
        <label htmlFor="ra-name">Full name *</label>
        <input id="ra-name" required minLength={2} maxLength={100} value={fullName} onChange={(e) => setFullName(e.target.value)} />
      </div>

      <div className="field">
        <label htmlFor="ra-chapter">Your chapter *</label>
        <select id="ra-chapter" required value={chapterCode} onChange={(e) => setChapterCode(e.target.value)}>
          <option value="">Choose…</option>
          {chapters.map((c) => (
            <option key={c.code} value={c.code}>
              {c.name}
            </option>
          ))}
        </select>
      </div>

      {chapterCode && (
        <div className="field">
          <label htmlFor="ra-member">Which one is you?</label>
          <select id="ra-member" value={memberId} onChange={(e) => setMemberId(e.target.value)}>
            <option value="new">I'm not listed yet / I'm new</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.fullName} — {m.roleTitle}
              </option>
            ))}
          </select>
          <small>Pick your name if you're already listed on the chapter page.</small>
        </div>
      )}

      <div className="field">
        <label htmlFor="ra-msg">Note for your coordinator</label>
        <textarea
          id="ra-msg"
          maxLength={500}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="e.g. I joined at the Pune workshop in November."
        />
      </div>

      <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? "Sending…" : "Send request"}
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          disabled={busy}
          onClick={() => {
            void signOutGeoHive().finally(onCancel);
          }}
        >
          Use another account
        </button>
      </div>
      <p style={{ fontSize: "0.8rem", color: "var(--ink-soft)", marginTop: "1rem" }}>
        We store your email, name, chapter and note so your coordinator can review the request. Under 16? Ask a parent,
        guardian or teacher first. See the <a href="/privacy" style={{ color: "var(--rust)" }}>Privacy Policy</a>.
      </p>
    </form>
  );
}
