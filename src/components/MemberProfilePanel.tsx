import { useCallback, useEffect, useState } from "react";
import { parseMemberLinksSafe } from "../lib/members";
import { uploadSelfServiceImage } from "../lib/client-media";
import type { ProfileEdit } from "../lib/leaders";
import type { ChapterMemberRecord, SessionUser } from "../lib/types";

interface SelfProfileResponse {
  profile: ChapterMemberRecord | null;
  pending: ProfileEdit | null;
  pendingSubmittedAt?: string | null;
  reviewNote: string;
  canSelfPublish: boolean;
  awaitingReview?: boolean;
  error?: string;
}

interface Props {
  user: SessionUser;
  onBanner: (b: { kind: "ok" | "err"; text: string }) => void;
}

export default function MemberProfilePanel({ user, onBanner }: Props) {
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<ChapterMemberRecord | null>(null);
  const [fullName, setFullName] = useState("");
  const [slug, setSlug] = useState("");
  const [institution, setInstitution] = useState("");
  const [photoUrl, setPhotoUrl] = useState("");
  const [researchInterests, setResearchInterests] = useState("");
  const [bio, setBio] = useState("");
  const [bioMd, setBioMd] = useState("");
  const [website, setWebsite] = useState("");
  const [orcid, setOrcid] = useState("");
  const [linkedin, setLinkedin] = useState("");
  const [github, setGithub] = useState("");
  const [publishConsent, setPublishConsent] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [pending, setPending] = useState<ProfileEdit | null>(null);
  const [pendingSubmittedAt, setPendingSubmittedAt] = useState<string | null>(null);
  const [reviewNote, setReviewNote] = useState("");
  const [canSelfPublish, setCanSelfPublish] = useState(false);

  const applyResponse = (data: SelfProfileResponse) => {
    const p = data.profile;
    setProfile(p);
    setPending(data.pending);
    setPendingSubmittedAt(data.pendingSubmittedAt ?? null);
    setReviewNote(data.reviewNote || "");
    setCanSelfPublish(Boolean(data.canSelfPublish));
    if (!p) return;
    // Show the version the member is working on: their pending edit if any.
    const src = data.pending;
    setFullName(src?.fullName || p.full_name || "");
    setSlug(src ? src.slug : p.slug || "");
    setInstitution(src ? src.institution : p.institution || "");
    setPhotoUrl(src ? src.photoUrl : p.photo_url || "");
    setResearchInterests(src ? src.researchInterests : p.research_interests || "");
    setBio(src ? src.bio : p.bio || "");
    setBioMd(src ? src.bioMd : p.bio_md || "");
    const links = parseMemberLinksSafe(src ? src.linksJson : p.links_json);
    setWebsite(links.website || "");
    setOrcid(links.orcid || "");
    setLinkedin(links.linkedin || "");
    setGithub(links.github || "");
  };

  const loadProfile = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/members/me");
      if (res.ok) applyResponse((await res.json()) as SelfProfileResponse);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  const handleSave = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!publishConsent) {
      onBanner({
        kind: "err",
        text: "Please tick the box to say your page can be shown publicly.",
      });
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/members/me", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          fullName: fullName.trim(),
          slug,
          institution,
          photoUrl,
          researchInterests,
          bio,
          bioMd,
          linksJson: { website, orcid, linkedin, github },
          consentAccepted: publishConsent,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as SelfProfileResponse;
      if (!res.ok || !data.profile) {
        onBanner({ kind: "err", text: data.error || "Failed to update personal page." });
        return;
      }
      applyResponse(data);
      onBanner({
        kind: "ok",
        text: data.awaitingReview
          ? "Sent to your coordinator for review. Your current page stays up until they approve it."
          : "Saved and published your personal page.",
      });
    } finally {
      setSaving(false);
    }
  };

  const handlePhoto = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      const res = await uploadSelfServiceImage<{ url: string }>("/api/members/me/photo", file, 800);
      if (!res.ok) {
        onBanner({ kind: "err", text: res.error });
        return;
      }
      setPhotoUrl(res.data.url);
      onBanner({ kind: "ok", text: "Photo uploaded. Save the page to use it." });
    } finally {
      setUploading(false);
    }
  };

  if (loading) {
    return (
      <div className="card">
        <p style={{ margin: 0 }}>Loading your page…</p>
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="card">
        <h3 style={{ marginTop: 0 }}>My page</h3>
        <p>
          Your account (<code>{user.email}</code>) isn't connected to your entry on your chapter's member list yet,
          so there's no page to edit. Ask your coordinator to press <strong>Link account</strong> next to
          your name (in <strong>Chapter &amp; members</strong>). Then come back here.
        </p>
      </div>
    );
  }

  const pageSlug = slug || profile.slug || "";
  const linkCount = [website, orcid, linkedin, github].filter((v) => v.trim()).length;
  const moreCount = [bioMd, researchInterests].filter((v) => v.trim()).length;

  return (
    <form onSubmit={handleSave} className="card mypage">
      <header className="mypage-head">
        <div>
          <h3>{profile.full_name}</h3>
          <p className="mypage-sub">
            {profile.role_title} · {profile.chapter_code.toUpperCase()}
          </p>
        </div>
        {pageSlug && (
          <a href={`/members/${encodeURIComponent(pageSlug)}`} target="_blank" rel="noopener noreferrer" className="btn btn-ghost btn-sm">
            View my page
          </a>
        )}
      </header>

      {reviewNote ? (
        <div className="mypage-status mypage-status--returned">
          <strong>Your coordinator sent this back:</strong> {reviewNote} Make the change and send it again.
        </div>
      ) : pending && pendingSubmittedAt ? (
        <div className="mypage-status">
          <strong>Waiting for your coordinator.</strong> Your current page stays up until they approve the changes.
        </div>
      ) : !canSelfPublish ? (
        <p className="mypage-hint">Your coordinator checks changes before they appear on i-gymyouth.org.</p>
      ) : null}

      <section className="mypage-essentials">
        <div className="mypage-photo">
          {photoUrl ? (
            <img src={photoUrl} alt="Your photo" width={96} height={96} />
          ) : (
            <span className="mypage-photo-empty" aria-hidden="true">
              {profile.full_name
                .split(/\s+/)
                .map((w) => w[0])
                .slice(0, 2)
                .join("")}
            </span>
          )}
          <label className="btn btn-ghost btn-sm mypage-upload">
            {uploading ? "Uploading…" : photoUrl ? "Change photo" : "Add a photo"}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              disabled={uploading}
              onChange={(e) => {
                void handlePhoto(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
          {photoUrl && (
            <button type="button" className="mypage-remove" onClick={() => setPhotoUrl("")}>
              Remove
            </button>
          )}
        </div>

        <div className="mypage-fields">
          <div className="field">
            <label htmlFor="mp-name">Your name</label>
            <input
              id="mp-name"
              required
              minLength={2}
              maxLength={120}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              autoComplete="name"
            />
            <span className="field-hint">
              This is the name shown with your page on i-gymyouth.org
              {canSelfPublish ? "." : " — your coordinator checks a new name before it goes live."}
            </span>
          </div>
          <div className="field">
            <label htmlFor="mp-inst">School or university</label>
            <input
              id="mp-inst"
              value={institution}
              onChange={(e) => setInstitution(e.target.value)}
              placeholder="e.g. Fergusson College, Pune"
            />
          </div>
          <div className="field">
            <label htmlFor="mp-bio">About you, in one line</label>
            <input
              id="mp-bio"
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              maxLength={200}
              placeholder="e.g. Geology student who loves volcanoes"
            />
          </div>
        </div>
      </section>

      <details className="mypage-more">
        <summary>
          More about you <span>optional{moreCount ? ` · ${moreCount} filled in` : ""}</span>
        </summary>
        <div className="field">
          <label htmlFor="mp-topics">Interests</label>
          <input
            id="mp-topics"
            value={researchInterests}
            onChange={(e) => setResearchInterests(e.target.value)}
            placeholder="e.g. Volcanology, GIS, Fossils"
          />
        </div>
        <div className="field">
          <label htmlFor="mp-md">A longer introduction</label>
          <textarea
            id="mp-md"
            value={bioMd}
            onChange={(e) => setBioMd(e.target.value)}
            placeholder="Projects, field trips, competitions… a few short paragraphs."
          />
          <span className="field-hint">You can use simple formatting: **bold**, *italic*, links, lists and headings.</span>
        </div>
        <div className="field">
          <label htmlFor="mp-slug">Page address</label>
          <div className="mypage-slug">
            <span>i-gymyouth.org/members/</span>
            <input id="mp-slug" required value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="in-your-name" />
          </div>
        </div>
      </details>

      <details className="mypage-more">
        <summary>
          Links <span>optional{linkCount ? ` · ${linkCount} added` : ""}</span>
        </summary>
        <div className="grid-2">
          <div className="field">
            <label htmlFor="mp-web">Website</label>
            <input id="mp-web" value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="https://…" />
          </div>
          <div className="field">
            <label htmlFor="mp-li">LinkedIn</label>
            <input id="mp-li" value={linkedin} onChange={(e) => setLinkedin(e.target.value)} placeholder="https://linkedin.com/in/…" />
          </div>
          <div className="field">
            <label htmlFor="mp-orcid">ORCID</label>
            <input id="mp-orcid" value={orcid} onChange={(e) => setOrcid(e.target.value)} placeholder="https://orcid.org/…" />
          </div>
          <div className="field">
            <label htmlFor="mp-gh">GitHub</label>
            <input id="mp-gh" value={github} onChange={(e) => setGithub(e.target.value)} placeholder="https://github.com/…" />
          </div>
        </div>
      </details>

      <label className="mypage-consent">
        <input type="checkbox" required checked={publishConsent} onChange={(e) => setPublishConsent(e.target.checked)} />
        <span>
          I'm happy for this to be shown publicly on i-gymyouth.org. If I'm under 16, a parent, guardian or teacher has
          agreed.{" "}
          <a href="/privacy" target="_blank" rel="noopener noreferrer">
            Privacy
          </a>
        </span>
      </label>

      <div className="mypage-actions">
        <button type="submit" disabled={saving || !publishConsent} className="btn btn-primary">
          {saving ? "Saving…" : canSelfPublish ? "Save changes" : "Send for review"}
        </button>
        {!publishConsent && <span className="mypage-hint">Tick the box above to save.</span>}
      </div>
    </form>
  );
}
