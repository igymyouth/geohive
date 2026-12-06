import { useCallback, useEffect, useState } from "react";
import { parseMemberLinksSafe } from "../lib/members";
import type { ChapterMemberRecord, SessionUser } from "../lib/types";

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
  const [saving, setSaving] = useState(false);

  const loadProfile = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/members/me");
      if (res.ok) {
        const data = (await res.json()) as { profile: ChapterMemberRecord | null };
        const p = data.profile;
        setProfile(p);
        if (p) {
          setSlug(p.slug || "");
          setInstitution(p.institution || "");
          setPhotoUrl(p.photo_url || "");
          setResearchInterests(p.research_interests || "");
          setBio(p.bio || "");
          setBioMd(p.bio_md || "");
          const links = parseMemberLinksSafe(p.links_json);
          setWebsite(links.website || "");
          setOrcid(links.orcid || "");
          setLinkedin(links.linkedin || "");
          setGithub(links.github || "");
        }
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  const handleSave = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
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
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        profile?: ChapterMemberRecord;
      };
      if (!res.ok || !data.profile) {
        onBanner({ kind: "err", text: data.error || "Failed to update personal page." });
        return;
      }
      setProfile(data.profile);
      setSlug(data.profile.slug || "");
      onBanner({ kind: "ok", text: "Saved your personal member page." });
    } finally {
      setSaving(false);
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
          Your signed-in account (<code>{user.email}</code>) is not correlated with a public chapter member
          entry yet. Ask a Chapter Coordinator or Core Admin to link your GeoHive User ID in{" "}
          <strong>Chapters &amp; CMS</strong>.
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
          <label htmlFor="mp-photo">Portrait URL (optional B2 or https://)</label>
          <input
            id="mp-photo"
            value={photoUrl}
            onChange={(e) => setPhotoUrl(e.target.value)}
            placeholder="/api/media/public/... or https://..."
          />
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

      <button type="submit" disabled={saving} className="btn btn-primary">
        {saving ? "Saving..." : "Save Personal Page"}
      </button>
    </form>
  );
}
