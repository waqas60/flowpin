import { useEffect, useState, type FormEvent } from "react";
import { flowpinApi } from "../api/flowpinApi";
import { useAuth } from "../context/AuthContext";
import type { FlagsmithConnectionStatus, GitHubConnectionStatus } from "../types/api";
import { FlowPinLogo } from "./FlowPinLogo";
import { LoadingState, StatusAlert } from "./StatusBanner";

interface OnboardingFlowProps {
  onFinished: () => void;
}

export function OnboardingFlow({ onFinished }: OnboardingFlowProps) {
  const { user, completeOnboarding } = useAuth();
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [ghStatus, setGhStatus] = useState<GitHubConnectionStatus | null>(null);
  const [fsStatus, setFsStatus] = useState<FlagsmithConnectionStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [apiUrl, setApiUrl] = useState("https://api.flagsmith.com");
  const [projectId, setProjectId] = useState("");
  const [apiToken, setApiToken] = useState("");

  useEffect(() => {
    void Promise.all([
      flowpinApi.getGitHubStatus().then(setGhStatus).catch(() => {}),
      flowpinApi.getFlagsmithStatus().then(setFsStatus).catch(() => {}),
    ]);
  }, []);

  async function handleInstallGitHubApp() {
    setError(null);
    setLoading(true);
    try {
      const { installUrl } = await flowpinApi.startGitHubAppInstall();
      window.location.href = installUrl;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to start GitHub App installation");
    } finally {
      setLoading(false);
    }
  }

  async function handleConnectFlagsmith(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const status = await flowpinApi.connectFlagsmith({
        apiUrl: apiUrl.trim(),
        apiToken: apiToken.trim(),
        projectId: Number(projectId),
      });
      setFsStatus(status);
      setApiToken("");
      setStep(4);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to verify Flagsmith credentials");
    } finally {
      setLoading(false);
    }
  }

  async function handleFinish() {
    setLoading(true);
    setError(null);
    try {
      await completeOnboarding();
      onFinished();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to complete onboarding");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="auth-shell">
      <div className="auth-card" style={{ maxWidth: "520px" }}>
        <div className="row" style={{ justifyContent: "space-between", marginBottom: "1rem" }}>
          <FlowPinLogo size={30} />
          <span className="badge">Step {step} of 4</span>
        </div>

        {error && <StatusAlert kind="error" message={error} onDismiss={() => setError(null)} />}
        {loading && <LoadingState label="Working..." />}

        {step === 1 && (
          <div>
            <h2 style={{ marginTop: 0 }}>Welcome to FlowPin, @{user?.githubUsername}</h2>
            <p className="muted">
              Your FlowPin account is ready. Next, you can grant repository access via the FlowPin
              GitHub App and optionally connect your Flagsmith project.
            </p>
            <div className="row" style={{ justifyContent: "space-between", marginBottom: 0 }}>
              <button type="button" className="secondary" onClick={() => void handleFinish()}>
                Skip Setup
              </button>
              <button type="button" onClick={() => setStep(2)}>
                Continue →
              </button>
            </div>
          </div>
        )}

        {step === 2 && (
          <div>
            <h2 style={{ marginTop: 0 }}>Connect GitHub App</h2>
            <p className="muted">
              Signing in with GitHub only verifies your identity. Installing the FlowPin GitHub App
              lets you choose exactly which repositories FlowPin can scan.
            </p>

            <div className="row">
              <span className={`badge ${ghStatus?.connected ? "ok" : "warn"}`}>
                {ghStatus?.connected
                  ? `Installed (@${ghStatus.githubLogin})`
                  : "Not installed yet"}
              </span>
              {!ghStatus?.connected && (
                <button type="button" disabled={loading} onClick={() => void handleInstallGitHubApp()}>
                  Install GitHub App
                </button>
              )}
            </div>

            <div className="row" style={{ justifyContent: "space-between", marginBottom: 0 }}>
              <button type="button" className="secondary" onClick={() => setStep(1)}>
                Back
              </button>
              <button type="button" onClick={() => setStep(3)}>
                {ghStatus?.connected ? "Continue →" : "Skip for now →"}
              </button>
            </div>
          </div>
        )}

        {step === 3 && (
          <div>
            <h2 style={{ marginTop: 0 }}>Connect Flagsmith (Optional)</h2>
            <p className="muted">
              Link your Flagsmith project so FlowPin can match code references against live flags.
              You can also connect Flagsmith later from the dashboard.
            </p>

            {fsStatus?.connected ? (
              <div className="alert alert-success">
                Connected to {fsStatus.projectName ?? `Project #${fsStatus.projectId}`}.
              </div>
            ) : (
              <form onSubmit={(e) => void handleConnectFlagsmith(e)}>
                <div className="field">
                  <label htmlFor="onb-fs-url">Flagsmith API URL</label>
                  <input
                    id="onb-fs-url"
                    type="url"
                    required
                    value={apiUrl}
                    onChange={(e) => setApiUrl(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="onb-fs-proj">Project ID</label>
                  <input
                    id="onb-fs-proj"
                    type="number"
                    required
                    min={1}
                    value={projectId}
                    onChange={(e) => setProjectId(e.target.value)}
                    placeholder="e.g. 56106"
                  />
                </div>
                <div className="field">
                  <label htmlFor="onb-fs-token">Organisation API Token</label>
                  <input
                    id="onb-fs-token"
                    type="password"
                    required
                    value={apiToken}
                    onChange={(e) => setApiToken(e.target.value)}
                    placeholder="Token is encrypted on the server"
                  />
                </div>
                <button type="submit" disabled={loading} style={{ marginBottom: "0.85rem" }}>
                  Verify &amp; Connect Flagsmith
                </button>
              </form>
            )}

            <div className="row" style={{ justifyContent: "space-between", marginBottom: 0 }}>
              <button type="button" className="secondary" onClick={() => setStep(2)}>
                Back
              </button>
              <button type="button" onClick={() => setStep(4)}>
                {fsStatus?.connected ? "Continue →" : "Skip for now →"}
              </button>
            </div>
          </div>
        )}

        {step === 4 && (
          <div>
            <h2 style={{ marginTop: 0 }}>Setup Complete</h2>
            <p className="muted">
              You are ready to open the FlowPin dashboard. Any skipped integrations can be connected
              anytime from the sidebar.
            </p>
            <div className="row" style={{ justifyContent: "space-between", marginBottom: 0 }}>
              <button type="button" className="secondary" onClick={() => setStep(3)}>
                Back
              </button>
              <button type="button" disabled={loading} onClick={() => void handleFinish()}>
                Open Dashboard →
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
