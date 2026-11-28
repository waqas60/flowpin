import { useEffect, useState, type FormEvent } from "react";
import { flowpinApi } from "../api/flowpinApi";
import type { WorkflowSnapshot, WorkflowStatus } from "../types/api";
import { EmptyState, LoadingState, StatusAlert } from "./StatusBanner";

interface WorkflowSectionProps {
  selectedOwner: string;
  selectedRepo: string;
  selectedBranch: string;
  selectedEnvironmentId: number | null;
}

export function WorkflowSection({
  selectedOwner,
  selectedRepo,
  selectedBranch,
  selectedEnvironmentId,
}: WorkflowSectionProps) {
  const [snapshots, setSnapshots] = useState<WorkflowSnapshot[]>([]);
  const [statusFilter, setStatusFilter] = useState<WorkflowStatus | "">("");
  const [workflowName, setWorkflowName] = useState("release-pipeline");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function loadSnapshots() {
    setLoading(true);
    setError(null);
    try {
      const data = await flowpinApi.listSnapshots({ status: statusFilter });
      setSnapshots(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load workflow snapshots");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadSnapshots();
  }, [statusFilter]);

  async function handleStartSnapshot(e: FormEvent) {
    e.preventDefault();
    if (!selectedEnvironmentId) {
      setError("Select a Flagsmith environment before creating a workflow snapshot.");
      return;
    }
    setError(null);
    setSuccess(null);
    try {
      const created = await flowpinApi.createSnapshot({
        environmentId: selectedEnvironmentId,
        workflowName: workflowName.trim() || "default-workflow",
        owner: selectedOwner || undefined,
        repo: selectedRepo || undefined,
        branch: selectedBranch || undefined,
      });
      setSuccess(`Created workflow snapshot ${created.id}`);
      await loadSnapshots();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create workflow snapshot");
    }
  }

  async function handleStatusChange(snapshotId: string, status: WorkflowStatus) {
    setError(null);
    setSuccess(null);
    try {
      await flowpinApi.updateSnapshotStatus(snapshotId, status);
      setSuccess(`Snapshot updated to ${status}`);
      await loadSnapshots();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update snapshot status");
    }
  }

  return (
    <section className="card">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h2>Workflows &amp; PostgreSQL Snapshots</h2>
        <div className="row" style={{ marginBottom: 0 }}>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as WorkflowStatus | "")}
          >
            <option value="">All Statuses</option>
            <option value="ACTIVE">ACTIVE</option>
            <option value="COMPLETED">COMPLETED</option>
            <option value="FAILED">FAILED</option>
            <option value="CANCELLED">CANCELLED</option>
          </select>
          <button className="secondary" disabled={loading} onClick={() => void loadSnapshots()}>
            Refresh
          </button>
        </div>
      </div>

      {error && <StatusAlert kind="error" message={error} />}
      {success && <StatusAlert kind="success" message={success} />}

      <form className="row" onSubmit={(e) => void handleStartSnapshot(e)}>
        <input
          type="text"
          value={workflowName}
          onChange={(e) => setWorkflowName(e.target.value)}
          placeholder="Workflow name"
        />
        <button type="submit" disabled={!selectedEnvironmentId || loading}>
          Pin New Workflow Snapshot
        </button>
      </form>

      {loading && <LoadingState label="Loading persisted snapshots..." />}

      {snapshots.length === 0 && !loading ? (
        <EmptyState label="No workflow snapshots found in PostgreSQL." />
      ) : (
        <table>
          <thead>
            <tr>
              <th>Workflow</th>
              <th>Repository &amp; Commit</th>
              <th>Status</th>
              <th>Flags</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {snapshots.map((snap) => (
              <tr key={snap.id}>
                <td>
                  <strong>{snap.workflowName}</strong>
                  <div className="muted"><code>{snap.id.slice(0, 8)}</code></div>
                </td>
                <td>
                  {snap.repository.fullName} @ <code>{snap.branch}</code>
                  <div className="muted"><code>{snap.commitSha.slice(0, 10)}</code></div>
                </td>
                <td>
                  <span
                    className={`badge ${
                      snap.status === "COMPLETED"
                        ? "ok"
                        : snap.status === "FAILED"
                          ? "err"
                          : "warn"
                    }`}
                  >
                    {snap.status}
                  </span>
                </td>
                <td>
                  <button
                    className="secondary"
                    onClick={() => setExpandedId(expandedId === snap.id ? null : snap.id)}
                  >
                    {Object.keys(snap.flags).length} flags
                  </button>
                  {expandedId === snap.id && (
                    <pre style={{ fontSize: "0.75rem", marginTop: "0.5rem" }}>
                      {JSON.stringify(snap.flags, null, 2)}
                    </pre>
                  )}
                </td>
                <td>
                  <div className="row" style={{ marginBottom: 0 }}>
                    <button
                      className="secondary"
                      disabled={snap.status === "COMPLETED"}
                      onClick={() => void handleStatusChange(snap.id, "COMPLETED")}
                    >
                      Complete
                    </button>
                    <button
                      className="secondary"
                      disabled={snap.status === "FAILED"}
                      onClick={() => void handleStatusChange(snap.id, "FAILED")}
                    >
                      Fail
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
