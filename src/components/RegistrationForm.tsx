import { useEffect, useRef, useState } from "react";
import { sanitizeExternalUrl } from "../lib/validation";

interface Props {
  slug: string;
  registrationRequired?: boolean;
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
  registrationRequired = true,
  registrationMode,
  externalUrl,
  turnstileSiteKey,
}: Props) {
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [countryOrCity, setCountryOrCity] = useState("");
  const [affiliation, setAffiliation] = useState("");
  const [notes, setNotes] = useState("");
  const [consentAccepted, setConsentAccepted] = useState(false);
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
    if (!registrationRequired || registrationMode === "closed" || registrationMode === "external") return;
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
  }, [registrationRequired, registrationMode, turnstileSiteKey]);

  if (!registrationRequired) {
    return (
      <div className="card">
        <span className="eyebrow">Open Attendance</span>
        <h3 style={{ marginTop: 0 }}>No Registration Required</h3>
        <p style={{ marginBottom: 0 }}>
          This event does not require prior registration. Use the calendar link to save the date and join at the scheduled time.
        </p>
      </div>
    );
  }

  if (registrationMode === "closed") {
    return (
      <div className="notice">
        Registration for this event is currently closed.
      </div>
    );
  }

  if (registrationMode === "external") {
    const parsedExternalUrl = sanitizeExternalUrl(externalUrl);
    const safeExternalUrl = parsedExternalUrl.ok ? parsedExternalUrl.value : null;
    return (
      <div className="card">
        <p>Registration is hosted externally for this event.</p>
        {safeExternalUrl && (
          <a href={safeExternalUrl} target="_blank" rel="noopener noreferrer" className="btn btn-primary">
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
    if (!consentAccepted) {
      setError("Please review and accept the Privacy Policy, Terms of Use, and minor/guardian notice before registering.");
      return;
    }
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
          consentAccepted,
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

      <div
        className="notice"
        style={{
          marginBottom: "1rem",
          padding: "0.75rem 0.9rem",
          background: "rgba(255, 251, 243, 0.7)",
          border: "1px solid var(--line)",
        }}
      >
        <label style={{ display: "flex", gap: "0.6rem", alignItems: "flex-start", margin: 0, fontWeight: 400, fontSize: "0.86rem", cursor: "pointer" }}>
          <input
            type="checkbox"
            required
            checked={consentAccepted}
            onChange={(e) => setConsentAccepted(e.target.checked)}
            style={{ width: "auto", marginTop: "0.22rem", flexShrink: 0 }}
          />
          <span>
            I agree to the{" "}
            <a href="/privacy" target="_blank" rel="noopener noreferrer" style={{ color: "var(--rust)" }}>
              Privacy Policy
            </a>{" "}
            and{" "}
            <a href="/terms" target="_blank" rel="noopener noreferrer" style={{ color: "var(--rust)" }}>
              Terms of Use
            </a>
            , and consent to GeoHive storing this registration and emailing my event pass from{" "}
            <code>geohive@i-gymyouth.org</code>.{" "}
            <strong>Youth &amp; under-16 notice:</strong> if you are under 16 (or below the minimum digital consent age
            in your country under GDPR, DPDP, or COPPA), please submit only with parent, legal guardian, or educator
            permission.
          </span>
        </label>
      </div>

      <button type="submit" className="btn btn-primary" disabled={submitting}>
        {submitting ? "Submitting..." : "Complete Registration"}
      </button>
    </form>
  );
}
