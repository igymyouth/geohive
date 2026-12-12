import { useState } from "react";

interface Props {
  title: string;
  url: string;
  chapterCode?: string | null;
  onBanner: (b: { kind: "ok" | "err"; text: string }) => void;
}

/**
 * One-click shortlink + QR shortcut for CMS/TLM rows: creates a published
 * GeoLinks shortlink for the target URL via POST /api/links, then offers
 * the survey-theme QR SVG download for the new shortlink.
 */
export default function ShortlinkQrButton({ title, url, chapterCode, onBanner }: Props) {
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<{ id: string; slug: string } | null>(null);

  if (created) {
    return (
      <span style={{ display: "inline-flex", gap: "0.35rem", alignItems: "center", flexWrap: "wrap" }}>
        <span className="mono" style={{ fontSize: "0.78rem" }}>
          /s/{created.slug}
        </span>
        <a
          className="btn btn-ghost btn-sm"
          href={`/api/links/${encodeURIComponent(created.id)}/qr.svg?theme=survey`}
          download={`igym-${created.slug}-qr.svg`}
        >
          QR
        </a>
      </span>
    );
  }

  return (
    <button
      type="button"
      className="btn btn-ghost btn-sm"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          const res = await fetch("/api/links", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              kind: "shortlink",
              title,
              url,
              chapterCode: chapterCode || undefined,
              published: true,
            }),
          });
          const data = (await res.json().catch(() => ({}))) as {
            error?: string;
            link?: { id?: string; short_slug?: string | null };
          };
          if (!res.ok || !data.link?.id) {
            onBanner({ kind: "err", text: data.error || "Failed to create shortlink." });
            return;
          }
          const slug = data.link.short_slug || data.link.id;
          setCreated({ id: data.link.id, slug });
          onBanner({ kind: "ok", text: `Shortlink /s/${slug} created.` });
        } catch {
          onBanner({ kind: "err", text: "Failed to create shortlink." });
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy ? "Creating..." : "Shortlink + QR"}
    </button>
  );
}
