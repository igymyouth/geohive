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
        text: "Please confirm the public profile & under-16 guardian notice before saving your page.",
      });
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/members/me", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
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
          ? "Sent to your chapter coordinator for review. Your current page stays up until they approve it."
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
        <p style={{ margin: 0 }}>Loading your linked GeoHive member profile...</p>
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="card">
        <h3 style={{ marginTop: 0 }}>My Personal Member Page</h3>
        <p>
          Your signed-in account (<code>{user.email}</code>) is not linked to a youth leader record yet. Ask your
          chapter coordinator to use <strong>Link account</strong> on your entry in the{" "}
          <strong>Members Sheet &amp; CMS</strong> tab.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={handleSave} className="card" style={{ maxWidth: "780px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", flexWrap: "wrap", marginBottom: "1rem" }}>
        <div>
          <span className="eyebrow" style={{ marginBottom: "0.25rem" }}>
            Correlated Member ID · {profile.id}
          </span>
          <h3 style={{ margin: 0 }}>
            {profile.full_name} ({profile.chapter_code.toUpperCase()} · {profile.role_title})
          </h3>
        </div>
        {(profile.slug || slug) && (
          <a
            href={`/members/${encodeURIComponent(profile.slug || slug)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-ghost btn-sm"
          >
            Preview /members/{profile.slug || slug} &#8599;
          </a>
        )}
      </div>

      {pending && pendingSubmittedAt && (
        <div className="notice" style={{ marginBottom: "1rem", padding: "0.75rem 0.9rem", border: "1px solid var(--line)" }}>
          <strong>Waiting for review.</strong> Your changes were sent to your chapter coordinator. Your current page
          stays public until they approve them. You can keep editing; saving again updates what they will see.
        </div>
      )}
      {reviewNote && (
        <div className="notice" style={{ marginBottom: "1rem", padding: "0.75rem 0.9rem", border: "1px solid var(--rust)" }}>
          <strong>Returned by your coordinator:</strong> {reviewNote}
          <br />
          Make the changes and save again to resubmit.
        </div>
      )}
      {!canSelfPublish && !pending && !reviewNote && (
        <p style={{ marginTop: 0, fontSize: "0.88rem" }}>
          Changes you save go to your chapter coordinator for a quick check before they appear on the website.
        </p>
      )}

      <div className="grid-2">
        <div className="field">
          <label htmlFor="mp-slug">Personal URL Handle *</label>
          <input
            id="mp-slug"
            required
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
            placeholder="in-aarav-sharma"
          />
        </div>
        <div className="field">
          <label htmlFor="mp-inst">School / University / Organization</label>
          <input
            id="mp-inst"
            value={institution}
            onChange={(e) => setInstitution(e.target.value)}
            placeholder="IISER / University / High School"
          />
        </div>
      </div>

      <div className="grid-2">
        <div className="field">
          <label htmlFor="mp-photo">Portrait photo</label>
          <div style={{ display: "flex", gap: "0.75rem", alignItems: "center" }}>
            {photoUrl ? (
              <img src={photoUrl} alt="" width={64} height={64} style={{ objectFit: "cover", borderRadius: "50%" }} />
            ) : null}
            <input
              id="mp-photo"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              disabled={uploading}
              onChange={(e) => {
                void handlePhoto(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            {photoUrl && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPhotoUrl("")}>
                Remove
              </button>
            )}
          </div>
          {uploading && <small>Uploading…</small>}
        </div>
        <div className="field">
          <label htmlFor="mp-topics">Geoscience Interests</label>
          <input
            id="mp-topics"
            value={researchInterests}
            onChange={(e) => setResearchInterests(e.target.value)}
            placeholder="Paleoclimatology, GIS, Seismology..."
          />
        </div>
      </div>

      <div className="field">
        <label htmlFor="mp-bio">Short Card Bio</label>
        <input
          id="mp-bio"
          value={bio}
          onChange={(e) => setBio(e.target.value)}
          placeholder="1–2 sentence summary shown on chapter cards"
        />
      </div>

      <div className="field">
        <label htmlFor="mp-md">Full Personal Page Bio (Markdown)</label>
        <textarea
          id="mp-md"
          value={bioMd}
          onChange={(e) => setBioMd(e.target.value)}
          placeholder="Projects, Olympiad notes, fieldwork highlights..."
        />
        <p style={{ margin: "0.35rem 0 0", fontSize: "0.78rem", color: "var(--ink-soft)" }}>
          Markdown supported: headings, **bold**, *italic*, `code`, links, images, lists,
          quotes, tables and code blocks. Raw HTML is shown as plain text.
        </p>
      </div>

      <div className="grid-2">
        <div className="field">
          <label htmlFor="mp-web">Website</label>
          <input id="mp-web" value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="https://..." />
        </div>
        <div className="field">
          <label htmlFor="mp-orcid">ORCID</label>
          <input id="mp-orcid" value={orcid} onChange={(e) => setOrcid(e.target.value)} placeholder="https://orcid.org/..." />
        </div>
      </div>

      <div className="grid-2">
        <div className="field">
          <label htmlFor="mp-li">LinkedIn</label>
          <input id="mp-li" value={linkedin} onChange={(e) => setLinkedin(e.target.value)} placeholder="https://linkedin.com/in/..." />
        </div>
        <div className="field">
          <label htmlFor="mp-gh">GitHub</label>
          <input id="mp-gh" value={github} onChange={(e) => setGithub(e.target.value)} placeholder="https://github.com/..." />
        </div>
      </div>

      <div
        className="notice"
        style={{
          marginBottom: "1rem",
          padding: "0.75rem 0.9rem",
          background: "rgba(255, 251, 243, 0.75)",
          border: "1px solid var(--line)",
        }}
      >
        <label style={{ display: "flex", gap: "0.6rem", alignItems: "flex-start", margin: 0, fontWeight: 400, fontSize: "0.86rem", cursor: "pointer" }}>
          <input
            type="checkbox"
            required
            checked={publishConsent}
            onChange={(e) => setPublishConsent(e.target.checked)}
            style={{ width: "auto", marginTop: "0.22rem", flexShrink: 0 }}
          />
          <span>
            <strong>Public directory &amp; minor consent notice:</strong> Fields saved above appear publicly on{" "}
            <code>/members/{slug || profile.slug || "your-handle"}</code>. Under GDPR / India DPDP / COPPA guidelines,
            members under 16 (or below local digital consent age) must only publish a profile with parent, guardian, or
            educator consent. See{" "}
            <a href="/privacy" target="_blank" rel="noopener noreferrer" style={{ color: "var(--rust)" }}>
              Privacy Policy
            </a>{" "}
            &amp;{" "}
            <a href="/terms" target="_blank" rel="noopener noreferrer" style={{ color: "var(--rust)" }}>
              Terms of Use
            </a>
            .
          </span>
        </label>
      </div>

      <button type="submit" disabled={saving || !publishConsent} className="btn btn-primary">
        {saving ? "Saving..." : canSelfPublish ? "Save & Publish" : "Save & Send for Review"}
      </button>
    </form>
  );
}
