import { useCallback, useEffect, useState } from "react";
import { flowpinApi } from "./api/flowpinApi";
import { FlagsmithSection } from "./components/FlagsmithSection";
import { FlowPinLogo } from "./components/FlowPinLogo";
import { GitHubSection } from "./components/GitHubSection";
import { LandingPage } from "./components/LandingPage";
import { LoginPage } from "./components/LoginPage";
import { OnboardingFlow } from "./components/OnboardingFlow";
import { ScannerSection } from "./components/ScannerSection";
import { ScanReportPanel } from "./components/ScanReportPanel";
import { StatusAlert } from "./components/StatusBanner";
import { WorkflowSection } from "./components/WorkflowSection";
import { AuthProvider, useAuth } from "./context/AuthContext";
import type {
  FlagsmithConnectionStatus,
  GitHubConnectionStatus,
  HealthStatus,
  ScanDetail,
  ScanImpact,
  ScanSummary,
} from "./types/api";

interface ToastItem {
  id: number;
  kind: "ok" | "err";
  message: string;
}

function DashboardOverview() {
  const { user, logout } = useAuth();
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);

  const [selectedOwner, setSelectedOwner] = useState("");
  const [selectedRepo, setSelectedRepo] = useState("");
  const [selectedBranch, setSelectedBranch] = useState("");
  const [selectedEnvironmentId, setSelectedEnvironmentId] = useState<number | null>(null);
  const [githubStatus, setGithubStatus] = useState<GitHubConnectionStatus | null>(null);
  const [flagsmithStatus, setFlagsmithStatus] = useState<FlagsmithConnectionStatus | null>(null);
  const [latestScan, setLatestScan] = useState<ScanSummary | null>(null);
  const [openingLatestReport, setOpeningLatestReport] = useState(false);
  const [activeReport, setActiveReport] = useState<{
    scan: ScanDetail;
    impact: ScanImpact | null;
    focusKey: number;
  } | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [readiness, setReadiness] = useState<Record<string, { ok: boolean; fix: string }> | null>(null);

  function openReport(scan: ScanDetail, impact: ScanImpact | null) {
    setActiveReport({ scan, impact, focusKey: Date.now() });
  }

  async function handleViewLatestReport() {
    if (!latestScan) return;
    setOpeningLatestReport(true);
    try {
      const [detail, impactData] = await Promise.all([
        flowpinApi.getScanDetail(latestScan.id),
        flowpinApi.getScanImpact(latestScan.id),
      ]);
      openReport(detail, impactData);
    } catch (err) {
      notify("err", err instanceof Error ? err.message : "Failed to load latest report");
    } finally {
      setOpeningLatestReport(false);
    }
  }

  function notify(kind: "ok" | "err", message: string) {
    const id = Date.now();
    setToasts((prev) => [...prev, { id, kind, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  }

  useEffect(() => {
    void flowpinApi
      .getHealth()
      .then(setHealth)
      .catch((err) =>
        setHealthError(err instanceof Error ? err.message : "Workspace unreachable")
      );
    void flowpinApi
      .getReadiness()
      .then((data) => setReadiness(data.checks))
      .catch(() => setReadiness(null));
  }, []);

  const readinessEntries = Object.entries(readiness ?? {});
  const readinessPassed = readinessEntries.filter(([, check]) => check.ok).length;
  const readinessFailed = readinessEntries.length - readinessPassed;

  if (!user) return null;

  return (
    <div className="dash-page">
      <header className="topbar">
        <div className="topbar-inner">
          <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
            <FlowPinLogo size={30} />
            <span className="badge">Overview</span>
          </div>

          <div className="topbar-meta">
            {health ? (
              <span className={`badge ${health.database.connected ? "ok" : "err"}`}>
                Workspace: {health.database.connected ? "Ready" : "Unavailable"}
              </span>
            ) : (
              <span className="badge warn">Checking workspace...</span>
            )}
            <span className={`badge ${githubStatus?.connected ? "ok" : "warn"}`}>
              GitHub App: {githubStatus?.connected ? `@${githubStatus.githubLogin}` : "Not installed"}
            </span>
            <span className={`badge ${flagsmithStatus?.connected ? "ok" : "warn"}`}>
              Flagsmith: {flagsmithStatus?.connected ? "Connected" : "Not connected"}
            </span>

            <span className="user-chip">
              {user.githubAvatarUrl && (
                <img
                  src={user.githubAvatarUrl}
                  alt=""
                  width={22}
                  height={22}
                  style={{ borderRadius: "999px" }}
                />
              )}
              <span>@{user.githubUsername}</span>
            </span>

            <button
              type="button"
              className="secondary"
              style={{ padding: "0.38rem 0.8rem", fontSize: "0.8rem" }}
              onClick={() => void logout()}
            >
              Sign Out
            </button>
          </div>
        </div>
      </header>

      <main className="content">
        {healthError && (
          <StatusAlert
            kind="error"
            message={`Unable to reach FlowPin workspace: ${healthError}`}
          />
        )}

        <section className="overview-hero">
          <div className="overview-hero-copy">
            <h1>Release overview</h1>
            <p>
              {githubStatus?.connected && flagsmithStatus?.connected
                ? latestScan
                  ? `GitHub and Flagsmith are both synced. The latest scan covered ${latestScan.filesScanned} files and found ${latestScan.totalReferences} flag references.`
                  : "GitHub and Flagsmith are both synced. Run a repository scan to inspect flag references."
                : "Connect GitHub App and Flagsmith to scan repositories and map live feature flags."}
            </p>
            <div className="overview-hero-actions">
              <button
                type="button"
                className="overview-btn"
                onClick={() => {
                  document.getElementById("scanner-section")?.scrollIntoView({ behavior: "smooth" });
                }}
              >
                Open Scanner
              </button>
              <button
                type="button"
                className="overview-btn"
                disabled={!latestScan || openingLatestReport}
                onClick={() => void handleViewLatestReport()}
              >
                {openingLatestReport ? "Loading..." : "View Report"}
              </button>
            </div>
          </div>

          <div className="overview-hero-stats">
            <div className="overview-stat-box">
              <div className="overview-stat-label">GitHub App</div>
              <div className="overview-stat-value">
                {githubStatus?.connected ? `@${githubStatus.githubLogin}` : "Not installed"}
              </div>
            </div>
            <div className="overview-stat-box">
              <div className="overview-stat-label">Repository</div>
              <div className="overview-stat-value">
                {selectedOwner && selectedRepo ? `${selectedOwner}/${selectedRepo}` : "None"}
              </div>
            </div>
            <div className="overview-stat-box">
              <div className="overview-stat-label">Flagsmith Project</div>
              <div className="overview-stat-value">
                {flagsmithStatus?.connected
                  ? flagsmithStatus.projectName ?? `#${flagsmithStatus.projectId}`
                  : "Disconnected"}
              </div>
            </div>
            <div className="overview-stat-box">
              <div className="overview-stat-label">Active Branch</div>
              <div className="overview-stat-value">{selectedBranch || "—"}</div>
            </div>
          </div>
        </section>

        {readinessEntries.length > 0 && (
          <details className="readiness-details">
            <summary>
              <span>Setup status</span>
              <span className={`readiness-count ${readinessFailed ? "needs-attention" : ""}`}>
                {readinessPassed}/{readinessEntries.length} ready
                {readinessFailed > 0 && ` · ${readinessFailed} needs attention`}
              </span>
            </summary>
            <div className="readiness-grid">
              {readinessEntries.map(([name, check]) => (
                <div className="readiness-item" key={name}>
                  <span className={`readiness-dot ${check.ok ? "ready" : "failed"}`} />
                  <div>
                    <strong>
                      {name === "githubInstalled"
                        ? "GitHub App"
                        : name === "githubPermissions"
                          ? "GitHub permissions"
                          : name === "flagsmith"
                            ? "Flagsmith"
                            : "Groq AI"}
                    </strong>
                    <span>{check.ok ? "Ready" : check.fix}</span>
                  </div>
                </div>
              ))}
            </div>
          </details>
        )}

        <div className="dash-grid-2">
          <GitHubSection
            selectedOwner={selectedOwner}
            selectedRepo={selectedRepo}
            selectedBranch={selectedBranch}
            onSelectRepo={(owner, repo, defaultBranch) => {
              setSelectedOwner(owner);
              setSelectedRepo(repo);
              setSelectedBranch(defaultBranch);
            }}
            onSelectBranch={setSelectedBranch}
            onStatusChange={setGithubStatus}
            onNotify={notify}
          />

          <FlagsmithSection
            selectedEnvironmentId={selectedEnvironmentId}
            onSelectEnvironment={setSelectedEnvironmentId}
            onStatusChange={setFlagsmithStatus}
            onNotify={notify}
          />
        </div>

        <div className="dash-grid-main" id="scanner-section">
          <ScannerSection
            selectedOwner={selectedOwner}
            selectedRepo={selectedRepo}
            selectedBranch={selectedBranch}
            onSelectReport={openReport}
            onLatestScanChange={setLatestScan}
            onNotify={notify}
          />

          <WorkflowSection
            selectedOwner={selectedOwner}
            selectedRepo={selectedRepo}
            selectedBranch={selectedBranch}
            selectedEnvironmentId={selectedEnvironmentId}
          />
        </div>

        {activeReport && (
          <ScanReportPanel
            scan={activeReport.scan}
            impact={activeReport.impact}
            focusKey={activeReport.focusKey}
            onClose={() => setActiveReport(null)}
          />
        )}
      </main>

      {toasts.length > 0 && (
        <div className="toast-stack" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className={`toast ${t.kind}`}>
              {t.message}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function AppRouter() {
  const { user, loading } = useAuth();
  const [pathname, setPathname] = useState(() => window.location.pathname);

  const navigate = useCallback((nextPath: string) => {
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, "", nextPath);
    }
    setPathname(nextPath);
  }, []);

  useEffect(() => {
    const onPop = () => setPathname(window.location.pathname);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  if (pathname === "/login") {
    return (
      <LoginPage
        onBackHome={() => navigate("/")}
        onAuthenticatedRedirect={() =>
          navigate(user && !user.onboardingCompleted ? "/onboarding" : "/")
        }
      />
    );
  }

  if (loading) {
    return (
      <div className="auth-shell">
        <div className="auth-card">
          <div className="muted">Verifying your session...</div>
        </div>
      </div>
    );
  }

  if (!user) {
    return <LandingPage onOpenAuth={() => navigate("/login")} />;
  }

  if (pathname === "/onboarding" || !user.onboardingCompleted) {
    return <OnboardingFlow onFinished={() => navigate("/")} />;
  }

  return <DashboardOverview />;
}

export function App() {
  return (
    <AuthProvider>
      <AppRouter />
    </AuthProvider>
  );
}
