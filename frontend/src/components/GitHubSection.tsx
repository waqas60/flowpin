import { useEffect, useRef, useState } from "react";
import { flowpinApi } from "../api/flowpinApi";
import type {
  GitHubBranch,
  GitHubConnectionStatus,
  GitHubRepositorySummary,
  WebhookDelivery,
} from "../types/api";
import { ConfirmDialog } from "./ConfirmDialog";
import { EmptyState, LoadingState, StatusAlert } from "./StatusBanner";

interface GitHubSectionProps {
  selectedOwner: string;
  selectedRepo: string;
  selectedBranch: string;
  onSelectRepo: (owner: string, repo: string, defaultBranch: string) => void;
  onSelectBranch: (branch: string) => void;
  onStatusChange?: (status: GitHubConnectionStatus) => void;
  onNotify?: (kind: "ok" | "err", message: string) => void;
}

export function GitHubSection({
  selectedOwner,
  selectedRepo,
  selectedBranch,
  onSelectRepo,
  onSelectBranch,
  onStatusChange,
  onNotify,
}: GitHubSectionProps) {
  const [connStatus, setConnStatus] = useState<GitHubConnectionStatus | null>(null);
  const [installedRepos, setInstalledRepos] = useState<GitHubRepositorySummary[]>([]);
  const [summary, setSummary] = useState<GitHubRepositorySummary | null>(null);
  const [branches, setBranches] = useState<GitHubBranch[]>([]);
  const [deliveries, setDeliveries] = useState<WebhookDelivery[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const loadedTargetKeyRef = useRef<string | null>(null);

  async function loadGitHubData(owner?: string, repo?: string, branch?: string) {
    setLoading(true);
    setError(null);
    try {
      const status = await flowpinApi.getGitHubStatus();
      setConnStatus(status);
      onStatusChange?.(status);

      if (!status.connected) {
        setInstalledRepos([]);
        setSummary(null);
        setBranches([]);
        setDeliveries([]);
        return;
      }

      const reposList = await flowpinApi.listInstalledRepositories();
      setInstalledRepos(reposList);

      const targetOwner = owner || reposList[0]?.owner;
      const targetRepo = repo || reposList[0]?.name;
      if (!targetOwner || !targetRepo) {
        setSummary(null);
        setBranches([]);
        return;
      }

      const [repoSummary, branchList, webhookList] = await Promise.all([
        flowpinApi.getRepositorySummary({
          owner: targetOwner,
          repo: targetRepo,
          branch,
        }),
        flowpinApi.listBranches({ owner: targetOwner, repo: targetRepo }),
        flowpinApi.listWebhookDeliveries().catch(() => [] as WebhookDelivery[]),
      ]);

      setSummary(repoSummary);
      setBranches(branchList);
      setDeliveries(webhookList);

      loadedTargetKeyRef.current = `${repoSummary.owner}/${repoSummary.name}@${repoSummary.branch}`;
      if (!selectedOwner && !selectedRepo) {
        onSelectRepo(repoSummary.owner, repoSummary.name, repoSummary.branch);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load GitHub data");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (selectedOwner && selectedRepo && selectedBranch) {
      const targetKey = `${selectedOwner}/${selectedRepo}@${selectedBranch}`;
      if (loadedTargetKeyRef.current === targetKey) {
        return;
      }
    }
    void loadGitHubData(
      selectedOwner || undefined,
      selectedRepo || undefined,
      selectedBranch || undefined
    );
  }, [selectedOwner, selectedRepo, selectedBranch]);

  async function handleInstallApp() {
    setError(null);
    try {
      const { installUrl } = await flowpinApi.startGitHubAppInstall();
      window.location.href = installUrl;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to start GitHub App installation";
      setError(msg);
      onNotify?.("err", msg);
    }
  }

  async function handleDisconnect() {
    setConfirmDisconnect(false);
    setLoading(true);
    try {
      await flowpinApi.disconnectGitHub();
      loadedTargetKeyRef.current = null;
      onSelectRepo("", "", "");
      onNotify?.("ok", "GitHub account disconnected");
      await loadGitHubData();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to disconnect GitHub";
      setError(msg);
      onNotify?.("err", msg);
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="card card-tint-github">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <div className="row" style={{ marginBottom: 0 }}>
          <h2>GitHub Integration</h2>
          <span className={`badge ${connStatus?.connected ? "ok" : "warn"}`}>
            {connStatus?.connected ? `Connected: @${connStatus.githubLogin}` : "Disconnected"}
          </span>
        </div>

        <div className="row" style={{ marginBottom: 0 }}>
          {connStatus?.connected ? (
            <>
              <button
                className="secondary"
                disabled={loading}
                onClick={() =>
                  void loadGitHubData(
                    selectedOwner || undefined,
                    selectedRepo || undefined,
                    selectedBranch || undefined
                  )
                }
              >
                Sync Repositories
              </button>
              <button
                className="secondary"
                disabled={loading}
                onClick={() => setConfirmDisconnect(true)}
              >
                Disconnect
              </button>
            </>
          ) : (
            <button disabled={loading} onClick={() => void handleInstallApp()}>
              Install GitHub App
            </button>
          )}
        </div>
      </div>

      {connStatus?.lastSyncedAt && (
        <p className="muted" style={{ marginTop: "0.25rem" }}>
          Last synchronized: {new Date(connStatus.lastSyncedAt).toLocaleString()}
        </p>
      )}

      {error && <StatusAlert kind="error" message={error} />}
      {loading && <LoadingState label="Syncing GitHub repositories..." />}

      {!connStatus?.connected && !loading && (
        <EmptyState label="Install the FlowPin GitHub App to authorize repositories and run source-code scans." />
      )}

      {connStatus?.connected && (
        <>
          <div className="field-grid-2">
            <label className="field-stack">
              <span className="field-label">Repository</span>
              <select
                className="pill-select"
                value={selectedOwner && selectedRepo ? `${selectedOwner}/${selectedRepo}` : ""}
                onChange={(e) => {
                  const found = installedRepos.find((r) => r.fullName === e.target.value);
                  if (found) {
                    onSelectRepo(found.owner, found.name, found.defaultBranch);
                  }
                }}
              >
                <option value="" disabled>
                  Select repository
                </option>
                {installedRepos.map((repo) => (
                  <option key={repo.id} value={repo.fullName}>
                    {repo.fullName}
                  </option>
                ))}
              </select>
            </label>

            <label className="field-stack">
              <span className="field-label">Branch</span>
              <select
                className="pill-select"
                value={selectedBranch || summary?.branch || ""}
                onChange={(e) => onSelectBranch(e.target.value)}
                disabled={branches.length === 0}
              >
                {branches.map((branch) => (
                  <option key={branch.name} value={branch.name}>
                    {branch.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {summary ? (
            <div className="info-pill-box">
              <code className="pill-code">{summary.fullName}</code>
              <span className="info-pill-group">
                <span>Branch</span>
                <code className="pill-code">{summary.branch}</code>
              </span>
              <span className="info-pill-group">
                <span>Commit</span>
                <code className="pill-code">{summary.latestCommitSha?.slice(0, 10) ?? "none"}</code>
              </span>
            </div>
          ) : (
            !loading && <EmptyState label="No authorized repositories found on this GitHub account." />
          )}

          {deliveries.length > 0 && (
            <div style={{ marginTop: "0.75rem" }}>
              <h3>Recent Webhook Deliveries</h3>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Event</th>
                      <th>Repository</th>
                      <th>Status</th>
                      <th>Summary</th>
                    </tr>
                  </thead>
                  <tbody>
                    {deliveries.slice(0, 5).map((d) => (
                      <tr key={d.deliveryId}>
                        <td><code>{d.event}</code></td>
                        <td>{d.repositoryFullName ?? "-"}</td>
                        <td><span className="badge">{d.status}</span></td>
                        <td>{d.summary ?? "-"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      <ConfirmDialog
        open={confirmDisconnect}
        title="Disconnect GitHub"
        message="This removes your encrypted GitHub OAuth token from FlowPin. Existing scan history remains intact."
        confirmLabel="Disconnect"
        onConfirm={() => void handleDisconnect()}
        onCancel={() => setConfirmDisconnect(false)}
      />
    </section>
  );
}
