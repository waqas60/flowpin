import { useEffect, useState } from "react";
import { flowpinApi } from "./api/flowpinApi";
import { AuthPage } from "./components/AuthPage";
import { FlagsmithSection } from "./components/FlagsmithSection";
import { FlowPinLogo } from "./components/FlowPinLogo";
import { GitHubSection } from "./components/GitHubSection";
import { LandingPage } from "./components/LandingPage";
import { ScannerSection } from "./components/ScannerSection";
import { LoadingState, StatusAlert } from "./components/StatusBanner";
import { WorkflowSection } from "./components/WorkflowSection";
import type {
  AuthUser,
  FlagsmithConnectionStatus,
  GitHubConnectionStatus,
  HealthStatus,
} from "./types/api";

type NavTab = "overview" | "github" | "flagsmith" | "scanner" | "workflows";

interface ToastItem {
  id: number;
  kind: "ok" | "err";
  message: string;
}

export function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [unauthView, setUnauthView] = useState<"landing" | "auth">("landing");
  const [authMode, setAuthMode] = useState<"login" | "register">("login");

  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<NavTab>("overview");
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [selectedOwner, setSelectedOwner] = useState("");
  const [selectedRepo, setSelectedRepo] = useState("");
  const [selectedBranch, setSelectedBranch] = useState("");
  const [selectedEnvironmentId, setSelectedEnvironmentId] = useState<number | null>(null);
  const [githubStatus, setGithubStatus] = useState<GitHubConnectionStatus | null>(null);
  const [flagsmithStatus, setFlagsmithStatus] = useState<FlagsmithConnectionStatus | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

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
        setHealthError(err instanceof Error ? err.message : "Backend unreachable")
      );

    void flowpinApi
      .getCurrentUser()
      .then((u) => setUser(u))
      .catch(() => setUser(null))
      .finally(() => setAuthChecked(true));
  }, []);

  async function handleLogout() {
    await flowpinApi.logout().catch(() => {});
    setUser(null);
    setUnauthView("landing");
    setSelectedOwner("");
    setSelectedRepo("");
    setSelectedBranch("");
    setSelectedEnvironmentId(null);
  }

  if (!authChecked) {
    return (
      <div className="auth-shell">
        <div className="auth-card">
          <LoadingState label="Loading FlowPin workspace..." />
        </div>
      </div>
    );
  }

  if (!user) {
    if (unauthView === "landing") {
      return (
        <LandingPage
          onOpenAuth={(mode = "register") => {
            setAuthMode(mode);
            setUnauthView("auth");
          }}
        />
      );
    }
    return (
      <AuthPage
        initialMode={authMode}
        onBack={() => setUnauthView("landing")}
        onAuthenticated={setUser}
      />
    );
  }

  const navItems: Array<{ id: NavTab; label: string }> = [
    { id: "overview", label: "Overview" },
    { id: "github", label: "GitHub" },
    { id: "flagsmith", label: "Flagsmith" },
    { id: "scanner", label: "Scanner & Impact" },
    { id: "workflows", label: "Workflows" },
  ];

  return (
    <div className="app-shell">
      {sidebarOpen && (
        <div
          className="sidebar-backdrop"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}
      <aside className={`sidebar ${sidebarOpen ? "open" : ""}`}>
        <div>
          <div className="auth-brand" style={{ marginBottom: 0 }}>
            <FlowPinLogo size={32} showWordmark={false} />
            <div>
              <strong>FlowPin</strong>
              <div className="muted" style={{ fontSize: "0.75rem" }}>Flag Intelligence</div>
            </div>
          </div>

          <nav className="sidebar-nav" aria-label="Primary Navigation">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`nav-item ${activeTab === item.id ? "active" : ""}`}
                onClick={() => {
                  setActiveTab(item.id);
                  setSidebarOpen(false);
                }}
              >
                <span>{item.label}</span>
              </button>
            ))}
          </nav>
        </div>

        <div style={{ borderTop: "1px solid var(--border)", paddingTop: "0.85rem" }}>
          <div style={{ fontSize: "0.84rem", fontWeight: 600 }}>{user.name}</div>
          <div className="muted" style={{ fontSize: "0.76rem", marginBottom: "0.6rem" }}>
            {user.email}
          </div>
          <button
            type="button"
            className="secondary"
            style={{ width: "100%" }}
            onClick={() => void handleLogout()}
          >
            Sign Out
          </button>
        </div>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <div className="topbar-title">
            <button
              type="button"
              className="secondary mobile-menu-btn"
              onClick={() => setSidebarOpen((o) => !o)}
            >
              Menu
            </button>
            <h1>{navItems.find((n) => n.id === activeTab)?.label ?? "FlowPin"}</h1>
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
              GitHub: {githubStatus?.connected ? `@${githubStatus.githubLogin}` : "Not connected"}
            </span>
            <span className={`badge ${flagsmithStatus?.connected ? "ok" : "warn"}`}>
              Flagsmith: {flagsmithStatus?.connected ? "Connected" : "Not connected"}
            </span>
          </div>
        </header>

        <main className="content">
          {healthError && (
            <StatusAlert
              kind="error"
              message={`Unable to connect to FlowPin backend: ${healthError}`}
            />
          )}

          {activeTab === "overview" && (
            <div className="stats-grid">
              <div className="stat-card">
                <div className="stat-label">GitHub Account</div>
                <div className="stat-value">
                  {githubStatus?.connected ? `@${githubStatus.githubLogin}` : "Disconnected"}
                </div>
              </div>
              <div className="stat-card">
                <div className="stat-label">Selected Repository</div>
                <div className="stat-value">
                  {selectedOwner && selectedRepo ? `${selectedOwner}/${selectedRepo}` : "None"}
                </div>
              </div>
              <div className="stat-card">
                <div className="stat-label">Flagsmith Project</div>
                <div className="stat-value">
                  {flagsmithStatus?.connected
                    ? flagsmithStatus.projectName ?? `#${flagsmithStatus.projectId}`
                    : "Disconnected"}
                </div>
              </div>
              <div className="stat-card">
                <div className="stat-label">Active Branch</div>
                <div className="stat-value">{selectedBranch || "—"}</div>
              </div>
            </div>
          )}

          {(activeTab === "overview" || activeTab === "github") && (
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
          )}

          {(activeTab === "overview" || activeTab === "flagsmith") && (
            <FlagsmithSection
              selectedEnvironmentId={selectedEnvironmentId}
              onSelectEnvironment={setSelectedEnvironmentId}
              onStatusChange={setFlagsmithStatus}
              onNotify={notify}
            />
          )}

          {(activeTab === "overview" || activeTab === "scanner") && (
            <ScannerSection
              selectedOwner={selectedOwner}
              selectedRepo={selectedRepo}
              selectedBranch={selectedBranch}
              onNotify={notify}
            />
          )}

          {(activeTab === "overview" || activeTab === "workflows") && (
            <WorkflowSection
              selectedOwner={selectedOwner}
              selectedRepo={selectedRepo}
              selectedBranch={selectedBranch}
              selectedEnvironmentId={selectedEnvironmentId}
            />
          )}
        </main>
      </div>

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
