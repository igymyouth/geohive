import { useEffect, useRef, useState } from "react";

interface Props {
  slug: string;
  registrationMode: "open" | "approval" | "closed" | "external";
  externalUrl?: string | null;
  turnstileSiteKey?: string;
}

declare global {
  interface Window {
    turnstile?: {
      render: (container: HTMLElement, opts: { sitekey: string; callback: (token: string) => void; "expired-callback"?: () => void }) => string;
      reset: (widgetId?: string) => void;
    };
  }
}

export default function RegistrationForm({
  slug,
  registrationMode,
  externalUrl,
  turnstileSiteKey,
}: Props) {
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [countryOrCity, setCountryOrCity] = useState("");
  const [affiliation, setAffiliation] = useState("");
  const [notes, setNotes] = useState("");
  const [turnstileToken, setTurnstileToken] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<{
    status: string;
    ticketCode: string;
    passUrl: string;
    emailSent: boolean;
  } | null>(null);

  const widgetRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (!turnstileSiteKey || !widgetRef.current) return;
    let cancelled = false;

    const mountWidget = () => {
      if (cancelled || !widgetRef.current || !window.turnstile) return;
      widgetRef.current.innerHTML = "";
      widgetIdRef.current = window.turnstile.render(widgetRef.current, {
        sitekey: turnstileSiteKey,
        callback: (token) => setTurnstileToken(token),
        "expired-callback": () => setTurnstileToken(""),
      });
    };

    if (window.turnstile) {
      mountWidget();
    } else {
      const script = document.createElement("script");
      script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      script.async = true;
      script.onload = mountWidget;
      document.head.appendChild(script);
    }

    return () => {
      cancelled = true;
    };
  }, [turnstileSiteKey]);

  if (registrationMode === "closed") {
    return (
      <div className="notice">
        Registration for this event is currently closed.
      </div>
    );
  }

  if (registrationMode === "external") {
    return (
      <div className="card">
        <p>Registration is hosted externally for this event.</p>
        {externalUrl && (
          <a href={externalUrl} target="_blank" rel="noopener noreferrer" className="btn btn-primary">
            Open External Registration &#8599;
          </a>
        )}
      </div>
    );
  }

  if (result) {
    return (
      <div className="notice notice--ok">
        <h4 style={{ marginTop: 0 }}>
          {result.status === "waitlisted"
            ? "Added to Waitlist"
            : result.status === "pending"
              ? "Registration Submitted for Review"
              : "Registration Confirmed"}
        </h4>
        <p style={{ color: "inherit" }}>
          Ticket Code: <strong className="mono">{result.ticketCode}</strong>
          <br />
          {result.emailSent ? (
            <>
              A confirmation email with your personal event pass link has been sent from{" "}
              <span className="mono">geohive@i-gymyouth.org</span>.
              <span style={{ display: "block", fontSize: "0.84rem", marginTop: "0.35rem", opacity: 0.85 }}>
                If it isn&apos;t in your primary inbox within a minute, please check your spam or promotions folder.
              </span>
            </>
          ) : (
            "Confirmation recorded. Save your personal event pass link below."
          )}
        </p>
        <a href={result.passUrl} className="btn btn-primary btn-sm">
          Open My Event Pass
        </a>
      </div>
    );
  }

  const handleSubmit = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError("");
    if (turnstileSiteKey && !turnstileToken) {
      setError("Please complete the verification check first.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`/api/events/${encodeURIComponent(slug)}/register`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          fullName,
          email,
          countryOrCity,
          affiliation,
          notes,
          turnstileToken,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        registration?: {
          status: string;
          ticketCode: string;
          passUrl: string;
          emailSent: boolean;
        };
      };
      if (!res.ok || !data.registration) {
        setError(data.error || `Registration failed (${res.status})`);
        if (widgetIdRef.current && window.turnstile) {
          window.turnstile.reset(widgetIdRef.current);
          setTurnstileToken("");
        }
        return;
      }
      setResult(data.registration);
    } catch {
      setError("Network error while submitting registration.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="card">
      <h3 style={{ marginTop: 0 }}>Register for this Event</h3>
      <p style={{ fontSize: "0.9rem" }}>
        No GeoHive account required. You will receive a personal event pass link from{" "}
        <span className="mono">geohive@i-gymyouth.org</span> (check your spam or promotions folder if needed).
      </p>

      {error && (
        <div className="notice notice--err" style={{ marginBottom: "1rem" }}>
          {error}
        </div>
      )}

      <div className="field">
        <label htmlFor="reg-name">Full Name *</label>
        <input
          id="reg-name"
          type="text"
          required
          minLength={2}
          maxLength={120}
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          placeholder="Your full name"
        />
      </div>

      <div className="field">
        <label htmlFor="reg-email">Email Address *</label>
        <input
          id="reg-email"
          type="email"
          required
          maxLength={254}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@example.org"
        />
      </div>

      <div className="grid-2">
        <div className="field">
          <label htmlFor="reg-loc">Country / City</label>
          <input
            id="reg-loc"
            type="text"
            maxLength={120}
            value={countryOrCity}
            onChange={(e) => setCountryOrCity(e.target.value)}
            placeholder="e.g. Bengaluru, India"
          />
        </div>

        <div className="field">
          <label htmlFor="reg-aff">School / Chapter / Organization</label>
          <input
            id="reg-aff"
            type="text"
            maxLength={160}
            value={affiliation}
            onChange={(e) => setAffiliation(e.target.value)}
            placeholder="e.g. I-GYM India"
          />
        </div>
      </div>

      <div className="field">
        <label htmlFor="reg-notes">Questions or Notes (optional)</label>
        <textarea
          id="reg-notes"
          maxLength={600}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Dietary, accessibility, or session topic interests"
        />
      </div>

      {turnstileSiteKey && (
        <div style={{ marginBottom: "1rem" }}>
          <div ref={widgetRef} />
        </div>
      )}

      <button type="submit" className="btn btn-primary" disabled={submitting}>
        {submitting ? "Submitting..." : "Complete Registration"}
      </button>
    </form>
  );
}
