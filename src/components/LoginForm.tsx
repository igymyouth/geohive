import { useState } from "react";
import {
  requestPasswordReset,
  signInWithEmailAndExchange,
  signInWithGoogleAndExchange,
} from "../lib/firebase-client";
import RequestAccessForm from "./RequestAccessForm";

export default function LoginForm() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [requestAccess, setRequestAccess] = useState(false);

  const handleGoogle = async () => {
    setError("");
    setInfo("");
    setLoading(true);
    try {
      const res = await signInWithGoogleAndExchange();
      if (res.canRequestAccess) {
        setRequestAccess(true);
        return;
      }
      if (!res.ok) {
        setError(res.error || "Google sign-in failed.");
        return;
      }
      window.location.href = "/dashboard";
    } catch (err) {
      setError(err instanceof Error ? err.message : "Google sign-in failed.");
    } finally {
      setLoading(false);
    }
  };

  const handleEmailLogin = async (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError("");
    setInfo("");
    setLoading(true);
    try {
      const res = await signInWithEmailAndExchange(email, password);
      if (res.canRequestAccess) {
        setRequestAccess(true);
        return;
      }
      if (!res.ok) {
        setError(res.error || "Sign-in failed.");
        return;
      }
      window.location.href = "/dashboard";
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invalid email or password.");
    } finally {
      setLoading(false);
    }
  };

  const handleReset = async () => {
    if (!email.trim()) {
      setError("Enter your invited email address first to receive a password reset link.");
      return;
    }
    setError("");
    setInfo("");
    setLoading(true);
    try {
      await requestPasswordReset(email);
      setInfo("Password reset link sent if an account exists for that email (check your spam folder if you don't see it).");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send reset email.");
    } finally {
      setLoading(false);
    }
  };

  if (requestAccess) {
    return <RequestAccessForm onCancel={() => setRequestAccess(false)} />;
  }

  return (
    <div className="card" style={{ maxWidth: "460px", marginInline: "auto" }}>
      <span className="eyebrow">Internal Access</span>
      <h2 style={{ fontSize: "1.75rem" }}>Sign in to GeoHive</h2>
      <p style={{ fontSize: "0.93rem" }}>
        For the I-GYM Core Team, Chapter Coordinators, and Youth Leaders. New here? Sign in with Google and you can ask
        your chapter to let you in.
      </p>

      {error && (
        <div className="notice notice--err" style={{ marginBottom: "1rem" }}>
          {error}
        </div>
      )}
      {info && (
        <div className="notice notice--ok" style={{ marginBottom: "1rem" }}>
          {info}
        </div>
      )}

      <button
        type="button"
        onClick={handleGoogle}
        disabled={loading}
        className="btn btn-primary"
        style={{ width: "100%", marginBottom: "1.25rem" }}
      >
        {loading ? "Signing in..." : "Continue with Google"}
      </button>

      <hr className="sheet-rule" style={{ marginBottom: "1.25rem" }} />

      <form onSubmit={handleEmailLogin}>
        <p className="mono" style={{ fontSize: "0.75rem", textTransform: "uppercase", marginBottom: "0.85rem" }}>
          Non-Google Fallback (Verified Email)
        </p>

        <div className="field">
          <label htmlFor="login-email">Email</label>
          <input
            id="login-email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="coordinator@example.org"
          />
        </div>

        <div className="field">
          <label htmlFor="login-password">Password</label>
          <input
            id="login-password"
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>

        <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap", alignItems: "center" }}>
          <button type="submit" disabled={loading} className="btn btn-ghost">
            Sign in with Email
          </button>
          <button
            type="button"
            onClick={handleReset}
            disabled={loading}
            className="btn btn-sm"
            style={{ background: "none", color: "var(--rust)", paddingInline: "0.4rem" }}
          >
            Forgot / Set Password?
          </button>
        </div>
      </form>

      <p style={{ fontSize: "0.8rem", color: "var(--ink-soft)", margin: "1.15rem 0 0", borderTop: "1px solid var(--line)", paddingTop: "0.85rem" }}>
        GeoHive uses Firebase Authentication and a strictly necessary <code>HttpOnly</code> session cookie. Under 16
        (or local digital consent age)? Sign in only with parent, guardian, or educator permission. Review our{" "}
        <a href="/privacy" style={{ color: "var(--rust)" }}>Privacy Policy</a> and{" "}
        <a href="/terms" style={{ color: "var(--rust)" }}>Terms of Use</a>.
      </p>
    </div>
  );
}
