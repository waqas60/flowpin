import { useState, type FormEvent } from "react";
import { flowpinApi } from "../api/flowpinApi";
import type { AuthUser } from "../types/api";
import { FlowPinLogo } from "./FlowPinLogo";
import { StatusAlert } from "./StatusBanner";

interface AuthPageProps {
  initialMode?: "login" | "register";
  onBack?: () => void;
  onAuthenticated: (user: AuthUser) => void;
}

export function AuthPage({
  initialMode = "login",
  onBack,
  onAuthenticated,
}: AuthPageProps) {
  const [mode, setMode] = useState<"login" | "register">(initialMode);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hasMinLen = password.length >= 8;
  const hasUpper = /[A-Z]/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasDigit = /[0-9]/.test(password);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const user =
        mode === "login"
          ? await flowpinApi.login({ email, password })
          : await flowpinApi.register({ name, email, password });
      onAuthenticated(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="auth-shell">
      <div className="auth-card">
        <div className="auth-brand">
          <FlowPinLogo size={34} showWordmark={false} />
          <div>
            <strong style={{ fontSize: "1.1rem" }}>FlowPin</strong>
            <div className="muted">Sign in to your workspace</div>
          </div>
        </div>

        <div className="auth-tabs" role="tablist">
          <button
            type="button"
            className={`auth-tab ${mode === "login" ? "active" : ""}`}
            onClick={() => {
              setMode("login");
              setError(null);
            }}
          >
            Sign In
          </button>
          <button
            type="button"
            className={`auth-tab ${mode === "register" ? "active" : ""}`}
            onClick={() => {
              setMode("register");
              setError(null);
            }}
          >
            Create Account
          </button>
        </div>

        {error && <StatusAlert kind="error" message={error} />}

        <form onSubmit={(e) => void handleSubmit(e)}>
          {mode === "register" && (
            <div className="field">
              <label htmlFor="auth-name">Full Name</label>
              <input
                id="auth-name"
                type="text"
                required
                minLength={2}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Jane Doe"
              />
            </div>
          )}

          <div className="field">
            <label htmlFor="auth-email">Work Email</label>
            <input
              id="auth-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="jane@company.com"
            />
          </div>

          <div className="field">
            <label htmlFor="auth-password">Password</label>
            <input
              id="auth-password"
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
            />
          </div>

          {mode === "register" && (
            <div className="muted" style={{ marginBottom: "0.9rem", fontSize: "0.78rem" }}>
              Password rules:{" "}
              <span style={{ color: hasMinLen ? "var(--ok-text)" : "inherit" }}>8+ chars</span> ·{" "}
              <span style={{ color: hasUpper ? "var(--ok-text)" : "inherit" }}>uppercase</span> ·{" "}
              <span style={{ color: hasLower ? "var(--ok-text)" : "inherit" }}>lowercase</span> ·{" "}
              <span style={{ color: hasDigit ? "var(--ok-text)" : "inherit" }}>number</span>
            </div>
          )}

          <button type="submit" disabled={submitting} style={{ width: "100%" }}>
            {submitting
              ? "Please wait..."
              : mode === "login"
                ? "Sign In"
                : "Create Account"}
          </button>
        </form>

        {onBack && (
          <div style={{ marginTop: "1rem", textAlign: "center" }}>
            <button
              type="button"
              className="secondary"
              onClick={onBack}
              style={{ width: "100%" }}
            >
              ← Back to Home
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
