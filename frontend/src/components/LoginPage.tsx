import { useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { FlowPinLogo } from "./FlowPinLogo";
import { StatusAlert } from "./StatusBanner";

interface LoginPageProps {
  onBackHome: () => void;
  onAuthenticatedRedirect: () => void;
}

export function LoginPage({
  onBackHome,
  onAuthenticatedRedirect,
}: LoginPageProps) {
  const { user, loading } = useAuth();
  const [redirecting, setRedirecting] = useState(false);
  const [policyModal, setPolicyModal] = useState<"privacy" | "terms" | null>(null);

  const urlParams = new URLSearchParams(window.location.search);
  const callbackError = urlParams.get("error");

  useEffect(() => {
    if (!loading && user) {
      onAuthenticatedRedirect();
    }
  }, [loading, user, onAuthenticatedRedirect]);

  function handleContinueWithGitHub() {
    setRedirecting(true);
    window.location.href = "/api/auth/github";
  }

  return (
    <div className="auth-shell">
      <div className="auth-card">
        <div className="auth-brand" style={{ justifyContent: "center", marginBottom: "1.5rem" }}>
          <FlowPinLogo size={36} />
        </div>

        <h1 style={{ margin: "0 0 0.45rem", fontSize: "1.4rem", textAlign: "center" }}>
          Welcome to FlowPin
        </h1>
        <p
          className="muted"
          style={{ margin: "0 0 1.5rem", textAlign: "center", fontSize: "0.92rem" }}
        >
          Connect your repositories. Understand your feature flags.
        </p>

        {callbackError && (
          <StatusAlert kind="error" message={callbackError} />
        )}

        <button
          type="button"
          onClick={handleContinueWithGitHub}
          disabled={redirecting || loading}
          style={{ width: "100%", padding: "0.72rem 1rem", fontSize: "0.92rem" }}
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="currentColor"
            aria-hidden="true"
          >
            <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0024 12c0-6.63-5.37-12-12-12z" />
          </svg>
          <span>{redirecting ? "Redirecting to GitHub..." : "Continue with GitHub"}</span>
        </button>

        <p
          className="muted"
          style={{ textAlign: "center", fontSize: "0.8rem", marginTop: "0.9rem" }}
        >
          Secure authentication powered by GitHub.
        </p>

        <div
          style={{
            display: "flex",
            justifyContent: "center",
            gap: "1rem",
            marginTop: "1rem",
            fontSize: "0.78rem",
          }}
        >
          <button
            type="button"
            className="secondary"
            style={{ padding: "0.25rem 0.65rem", fontSize: "0.76rem" }}
            onClick={() => setPolicyModal("privacy")}
          >
            Privacy Policy
          </button>
          <button
            type="button"
            className="secondary"
            style={{ padding: "0.25rem 0.65rem", fontSize: "0.76rem" }}
            onClick={() => setPolicyModal("terms")}
          >
            Terms of Service
          </button>
        </div>

        <div style={{ marginTop: "1.15rem" }}>
          <button
            type="button"
            className="secondary"
            onClick={onBackHome}
            style={{ width: "100%" }}
          >
            ← Back to Home
          </button>
        </div>
      </div>

      {policyModal && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => setPolicyModal(null)}
        >
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ marginTop: 0 }}>
              {policyModal === "privacy" ? "Privacy Policy" : "Terms of Service"}
            </h3>
            <p className="muted">
              {policyModal === "privacy"
                ? "FlowPin requests read-only GitHub identity details to create your account. Repository access is granted separately via the FlowPin GitHub App, and Flagsmith tokens are encrypted at rest."
                : "FlowPin is a read-only code analysis companion for Flagsmith. You remain in full control of your repositories, Flagsmith projects, and connected installations."}
            </p>
            <div className="row" style={{ justifyContent: "flex-end", marginBottom: 0 }}>
              <button type="button" onClick={() => setPolicyModal(null)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
