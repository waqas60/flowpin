import { useEffect, useState } from "react";
import { flowpinApi } from "../api/flowpinApi";
import type {
  GitHubBranch,
  GitHubRepositorySummary,
  WebhookDelivery,
} from "../types/api";
import { EmptyState, LoadingState, StatusAlert } from "./StatusBanner";

interface GitHubSectionProps {
  selectedOwner: string;
  selectedRepo: string;
  selectedBranch: string;
  onSelectRepo: (owner: string, repo: string, defaultBranch: string) => void;
  onSelectBranch: (branch: string) => void;
}

export function GitHubSection({
  selectedOwner,
  selectedRepo,
  selectedBranch,
  onSelectRepo,
  onSelectBranch,
}: GitHubSectionProps) {
  const [installedRepos, setInstalledRepos] = useState<GitHubRepositorySummary[]>([]);
  const [summary, setSummary] = useState<GitHubRepositorySummary | null>(null);
  const [branches, setBranches] = useState<GitHubBranch[]>([]);
  const [deliveries, setDeliveries] = useState<WebhookDelivery[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function loadGitHubData(owner?: string, repo?: string, branch?: string) {
    setLoading(true);
    setError(null);
    try {
      const [reposList, repoSummary, branchList, webhookList] = await Promise.all([
        flowpinApi.listInstalledRepositories(),
        flowpinApi.getRepositorySummary({ owner, repo, branch }),
        flowpinApi.listBranches({ owner, repo }),
        flowpinApi.listWebhookDeliveries().catch(() => [] as WebhookDelivery[]),
      ]);
      setInstalledRepos(reposList);
      setSummary(repoSummary);
      setBranches(branchList);
      setDeliveries(webhookList);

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
    void loadGitHubData(
      selectedOwner || undefined,
      selectedRepo || undefined,
      selectedBranch || undefined
    );
  }, [selectedOwner, selectedRepo, selectedBranch]);

  return (
    <section className="card">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h2>GitHub Repositories &amp; Webhooks</h2>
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
          Refresh GitHub
        </button>
      </div>

      {error && <StatusAlert kind="error" message={error} />}
      {loading && <LoadingState label="Loading GitHub repository data..." />}

      <div className="row">
        <label>
          Repository:{" "}
          <select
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

        <label>
          Branch:{" "}
          <select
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
        <div className="row">
          <span className="badge ok">{summary.fullName}</span>
          <span>Branch: <code>{summary.branch}</code></span>
          <span>Commit: <code>{summary.latestCommitSha?.slice(0, 10) ?? "none"}</code></span>
        </div>
      ) : (
        !loading && <EmptyState label="No GitHub repository loaded." />
      )}

      {deliveries.length > 0 && (
        <div>
          <h3>Recent Webhook Deliveries</h3>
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
      )}
    </section>
  );
}
