import { useEffect, useState } from "react";
import { flowpinApi } from "../api/flowpinApi";
import type { ScanDetail, ScanImpact, ScanSummary } from "../types/api";
import { EmptyState, LoadingState, StatusAlert } from "./StatusBanner";

interface ScannerSectionProps {
  selectedOwner: string;
  selectedRepo: string;
  selectedBranch: string;
  onNotify?: (kind: "ok" | "err", message: string) => void;
}

const SCANS_PAGE_SIZE = 5;

export function ScannerSection({
  selectedOwner,
  selectedRepo,
  selectedBranch,
  onNotify,
}: ScannerSectionProps) {
  const [scans, setScans] = useState<ScanSummary[]>([]);
  const [page, setPage] = useState(0);
  const [activeScan, setActiveScan] = useState<ScanDetail | null>(null);
  const [impact, setImpact] = useState<ScanImpact | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [matchFilter, setMatchFilter] = useState<"all" | "matched" | "unmatched">("all");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function loadScans(targetPage = page) {
    setLoading(true);
    setError(null);
    try {
      const list = await flowpinApi.listScans({
        limit: SCANS_PAGE_SIZE,
        offset: targetPage * SCANS_PAGE_SIZE,
      });
      setScans(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load scans");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadScans(page);
  }, [page]);

  async function handleRunScan() {
    if (!selectedOwner || !selectedRepo) {
      setError("Connect GitHub and select a repository before running a scan.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const detail = await flowpinApi.runScan({
        owner: selectedOwner,
        repo: selectedRepo,
        branch: selectedBranch || undefined,
      });
      setActiveScan(detail);
      const impactData = await flowpinApi.getScanImpact(detail.id);
      setImpact(impactData);
      setPage(0);
      await loadScans(0);
      onNotify?.("ok", `Scan completed (${detail.totalReferences} references found)`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to run source-code scan";
      setError(msg);
      onNotify?.("err", msg);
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

  const filteredResults = (activeScan?.results ?? []).filter((r) => {
    if (matchFilter === "matched" && !r.matched) return false;
    if (matchFilter === "unmatched" && r.matched) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      return (
        r.flagName.toLowerCase().includes(q) ||
        r.filePath.toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <section className="card">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h2>Source-Code Flag Scanner &amp; Dependency Impact</h2>
        <button disabled={loading || !selectedOwner || !selectedRepo} onClick={() => void handleRunScan()}>
          Scan Repository
        </button>
      </div>

      {error && <StatusAlert kind="error" message={error} />}
      {loading && <LoadingState label="Scanning repository and computing dependency impact..." />}

      {scans.length === 0 && !loading ? (
        <EmptyState label="No scans recorded yet. Select a repository and click 'Scan Repository'." />
      ) : (
        <div className="table-wrap">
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
        </div>
      )}

      {(page > 0 || scans.length === SCANS_PAGE_SIZE) && (
        <div className="row" style={{ justifyContent: "space-between", marginTop: "0.75rem" }}>
          <button
            className="secondary"
            disabled={loading || page === 0}
            onClick={() => setPage((p) => Math.max(0, p - 1))}
          >
            Previous
          </button>
          <span className="muted">Page {page + 1}</span>
          <button
            className="secondary"
            disabled={loading || scans.length < SCANS_PAGE_SIZE}
            onClick={() => setPage((p) => p + 1)}
          >
            Next
          </button>
        </div>
      )}

      {activeScan && (
        <div className="grid-2" style={{ marginTop: "1.25rem" }}>
          <div>
            <h3>Discovered Flag References ({filteredResults.length} / {activeScan.results.length})</h3>
            <div className="row">
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter by flag or file path..."
                style={{ flex: 1, minWidth: "160px" }}
              />
              <select
                value={matchFilter}
                onChange={(e) => setMatchFilter(e.target.value as "all" | "matched" | "unmatched")}
              >
                <option value="all">All</option>
                <option value="matched">Matched</option>
                <option value="unmatched">Unmatched</option>
              </select>
            </div>

            {filteredResults.length === 0 ? (
              <EmptyState label="No flag references match your filter." />
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Flag</th>
                      <th>Location</th>
                      <th>Match</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredResults.map((r) => (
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
              </div>
            )}
          </div>

          {impact && (
            <div>
              <h3>Dependency Impact Analysis</h3>
              {impact.impacts.length === 0 ? (
                <EmptyState label="No impact graph available for this scan." />
              ) : (
                impact.impacts.map((group) => (
                  <div
                    key={group.flagName}
                    style={{
                      border: "1px solid var(--border)",
                      borderRadius: "6px",
                      padding: "0.75rem",
                      marginBottom: "0.65rem",
                    }}
                  >
                    <div className="row" style={{ justifyContent: "space-between", marginBottom: "0.35rem" }}>
                      <code>{group.flagName}</code>
                      <span className={`badge ${group.matched ? "ok" : "warn"}`}>
                        {group.matched ? "In Flagsmith" : "Unmatched"}
                      </span>
                    </div>
                    <div className="muted">
                      Direct files ({group.directFiles.length}):{" "}
                      {group.directFiles.map((f) => <code key={f} style={{ marginRight: "4px" }}>{f}</code>)}
                    </div>
                    <div className="muted" style={{ marginTop: "0.25rem" }}>
                      Inferred dependents ({group.inferredImpactedFiles.length}):{" "}
                      {group.inferredImpactedFiles.length === 0
                        ? "none"
                        : group.inferredImpactedFiles.map((f) => (
                            <code key={f.filePath} style={{ marginRight: "4px" }}>
                              {f.filePath} (d{f.depth})
                            </code>
                          ))}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
