import { useEffect, useState } from "react";
import { flowpinApi } from "../api/flowpinApi";
import type { ScanDetail, ScanImpact, ScanSummary } from "../types/api";
import { EmptyState, LoadingState, StatusAlert } from "./StatusBanner";

interface ScannerSectionProps {
  selectedOwner: string;
  selectedRepo: string;
  selectedBranch: string;
}

export function ScannerSection({
  selectedOwner,
  selectedRepo,
  selectedBranch,
}: ScannerSectionProps) {
  const [scans, setScans] = useState<ScanSummary[]>([]);
  const [activeScan, setActiveScan] = useState<ScanDetail | null>(null);
  const [impact, setImpact] = useState<ScanImpact | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function loadScans() {
    setLoading(true);
    setError(null);
    try {
      const list = await flowpinApi.listScans();
      setScans(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load scans");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadScans();
  }, []);

  async function handleRunScan() {
    setLoading(true);
    setError(null);
    try {
      const detail = await flowpinApi.runScan({
        owner: selectedOwner || undefined,
        repo: selectedRepo || undefined,
        branch: selectedBranch || undefined,
      });
      setActiveScan(detail);
      const impactData = await flowpinApi.getScanImpact(detail.id);
      setImpact(impactData);
      await loadScans();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to run source-code scan");
    } finally {
      setLoading(false);
    }
  }

  async function handleInspectScan(scanId: string) {
    setLoading(true);
    setError(null);
    try {
      const [detail, impactData] = await Promise.all([
        flowpinApi.getScanDetail(scanId),
        flowpinApi.getScanImpact(scanId),
      ]);
      setActiveScan(detail);
      setImpact(impactData);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load scan details");
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="card">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h2>Source-Code Flag Scanner &amp; Dependency Impact</h2>
        <button disabled={loading} onClick={() => void handleRunScan()}>
          Scan Repository
        </button>
      </div>

      {error && <StatusAlert kind="error" message={error} />}
      {loading && <LoadingState label="Scanning repository and computing dependency impact..." />}

      {scans.length === 0 && !loading ? (
        <EmptyState label="No scans recorded yet. Click 'Scan Repository' to analyze source files." />
      ) : (
        <table>
          <thead>
            <tr>
              <th>Repository</th>
              <th>Files</th>
              <th>References</th>
              <th>Status</th>
              <th>Inspect</th>
            </tr>
          </thead>
          <tbody>
            {scans.map((s) => (
              <tr key={s.id}>
                <td>
                  {s.repositoryFullName} @ <code>{s.branch}</code>
                </td>
                <td>{s.filesScanned} scanned ({s.filesSkipped} skipped)</td>
                <td>
                  {s.totalReferences} ({s.matchedReferences} matched / {s.unmatchedReferences} unmatched)
                </td>
                <td>
                  <span
                    className={`badge ${
                      s.status === "COMPLETED"
                        ? "ok"
                        : s.status === "FAILED"
                          ? "err"
                          : "warn"
                    }`}
                  >
                    {s.status}
                  </span>
                  {s.status === "FAILED" && s.errorMessage && (
                    <div className="muted">{s.errorMessage}</div>
                  )}
                </td>
                <td>
                  <button className="secondary" onClick={() => void handleInspectScan(s.id)}>
                    View Report
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {activeScan && (
        <div className="grid-2" style={{ marginTop: "1rem" }}>
          <div>
            <h3>Discovered Flag References ({activeScan.results.length})</h3>
            {activeScan.results.length === 0 ? (
              <EmptyState label="No flag references detected in supported source files." />
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>Flag</th>
                    <th>Location</th>
                    <th>Match</th>
                  </tr>
                </thead>
                <tbody>
                  {activeScan.results.map((r) => (
                    <tr key={r.id}>
                      <td><code>{r.flagName}</code></td>
                      <td>
                        <code>{r.filePath}:{r.lineNumber}</code>
                        <div className="muted">{r.pattern}</div>
                      </td>
                      <td>
                        <span className={`badge ${r.matched ? "ok" : "warn"}`}>
                          {r.matched ? "Matched" : "Unmatched"}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {impact && (
            <div>
              <h3>Dependency Impact Analysis</h3>
              {impact.impacts.length === 0 ? (
                <EmptyState label="No impact graph available for this scan." />
              ) : (
                impact.impacts.map((group) => (
                  <div key={group.flagName} style={{ marginBottom: "0.75rem" }}>
                    <strong><code>{group.flagName}</code></strong>
                    <div>Direct files: {group.directFiles.join(", ")}</div>
                    <div className="muted">
                      Inferred impacted files:{" "}
                      {group.inferredImpactedFiles.length === 0
                        ? "none"
                        : group.inferredImpactedFiles
                            .map((f) => `${f.filePath} (depth ${f.depth})`)
                            .join(", ")}
                    </div>
                  </div>
                ))
              )}
              <div className="muted">
                {impact.limitations.map((lim) => (
                  <div key={lim}>• {lim}</div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
