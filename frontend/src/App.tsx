import { useEffect, useState } from "react";
import { flowpinApi } from "./api/flowpinApi";
import { FlagsmithSection } from "./components/FlagsmithSection";
import { GitHubSection } from "./components/GitHubSection";
import { ScannerSection } from "./components/ScannerSection";
import { StatusAlert } from "./components/StatusBanner";
import { WorkflowSection } from "./components/WorkflowSection";
import type { HealthStatus } from "./types/api";

export function App() {
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);

  const [selectedOwner, setSelectedOwner] = useState("");
  const [selectedRepo, setSelectedRepo] = useState("");
  const [selectedBranch, setSelectedBranch] = useState("");
  const [selectedEnvironmentId, setSelectedEnvironmentId] = useState<number | null>(null);

  useEffect(() => {
    void flowpinApi
      .getHealth()
      .then(setHealth)
      .catch((err) =>
        setHealthError(err instanceof Error ? err.message : "Backend unreachable")
      );
  }, []);

  return (
    <main className="layout">
      <header className="header">
        <div>
          <h1>FlowPin Dashboard</h1>
          <p className="muted">
            Feature flag snapshots, PostgreSQL persistence, GitHub repository scanning, and dependency impact
          </p>
        </div>

        <div>
          {health ? (
            <span className={`badge ${health.database.connected ? "ok" : "err"}`}>
              PostgreSQL: {health.database.state}
            </span>
          ) : (
            <span className="badge warn">Checking backend...</span>
          )}
        </div>
      </header>

      {healthError && (
        <StatusAlert
          kind="error"
          message={`Unable to connect to FlowPin backend: ${healthError}`}
        />
      )}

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
      />

      <FlagsmithSection
        selectedEnvironmentId={selectedEnvironmentId}
        onSelectEnvironment={setSelectedEnvironmentId}
      />

      <WorkflowSection
        selectedOwner={selectedOwner}
        selectedRepo={selectedRepo}
        selectedBranch={selectedBranch}
        selectedEnvironmentId={selectedEnvironmentId}
      />

      <ScannerSection
        selectedOwner={selectedOwner}
        selectedRepo={selectedRepo}
        selectedBranch={selectedBranch}
      />
    </main>
  );
}
