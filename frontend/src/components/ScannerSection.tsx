import { useEffect, useState } from "react";
import { flowpinApi } from "../api/flowpinApi";
import type { ScanDetail, ScanImpact, ScanSummary } from "../types/api";
import { EmptyState, LoadingState, StatusAlert } from "./StatusBanner";

interface ScannerSectionProps {
  selectedOwner: string;
  selectedRepo: string;
  selectedBranch: string;
  onSelectReport?: (scan: ScanDetail, impact: ScanImpact | null) => void;
  onLatestScanChange?: (scan: ScanSummary | null) => void;
  onNotify?: (kind: "ok" | "err", message: string) => void;
}

const SCANS_PAGE_SIZE = 5;

export function ScannerSection({
  selectedOwner,
  selectedRepo,
  selectedBranch,
  onSelectReport,
  onLatestScanChange,
  onNotify,
}: ScannerSectionProps) {
  const [scans, setScans] = useState<ScanSummary[]>([]);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scanPath, setScanPath] = useState("");
  const [historyExpanded, setHistoryExpanded] = useState(false);

  async function loadScans(targetPage = page) {
    setLoading(true);
    setError(null);
    try {
      const list = await flowpinApi.listScans({
        limit: SCANS_PAGE_SIZE,
        offset: targetPage * SCANS_PAGE_SIZE,
      });
      setScans(list);
      if (targetPage === 0) {
        onLatestScanChange?.(list[0] ?? null);
      }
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
      setError("Install the GitHub App and select a repository before running a scan.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const detail = await flowpinApi.runScan({
        owner: selectedOwner,
        repo: selectedRepo,
        branch: selectedBranch || undefined,
        scanPath: scanPath.trim() || undefined,
      });
      setHistoryExpanded(false);
      const impactData = await flowpinApi.getScanImpact(detail.id);
      onSelectReport?.(detail, impactData);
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
      onSelectReport?.(detail, impactData);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load scan details");
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="card">
      <div className="row" style={{ justifyContent: "space-between", alignItems: "center" }}>
        <h2>Flag Scanner &amp; Dependency Impact</h2>
        <div className="row" style={{ alignItems: "center" }}>
          <label style={{ display: "grid", gap: "0.25rem", fontSize: "0.78rem" }}>
            Scan folder (optional)
            <input
              value={scanPath}
              onChange={(e) => setScanPath(e.target.value)}
              placeholder="playground/checkout-app"
              style={{ minWidth: "16rem" }}
            />
            <span className="muted">Only this folder is scanned; flags used elsewhere are not counted.</span>
          </label>
          <button
            disabled={loading || !selectedOwner || !selectedRepo}
            onClick={() => void handleRunScan()}
          >
            Scan Repository
          </button>
        </div>
      </div>

      {error && <StatusAlert kind="error" message={error} onDismiss={() => setError(null)} />}
      {loading && <LoadingState label="Scanning repository and computing dependency impact..." />}

      {scans.length === 0 && !loading ? (
        <EmptyState label="No scans recorded yet. Select a repository and click 'Scan Repository'." />
      ) : (
        <div className="scan-list">
          {scans.filter((_, index) => historyExpanded || index === 0).map((s) => {
            const total = s.totalReferences > 0 ? s.totalReferences : 0;
            const matchedPct = total > 0 ? (s.matchedReferences / total) * 100 : 0;
            const unmatchedPct = total > 0 ? (s.unmatchedReferences / total) * 100 : 0;
            const statusKind =
              s.status === "COMPLETED" ? "ok" : s.status === "FAILED" ? "err" : "warn";
            const statusLabel =
              s.status === "COMPLETED"
                ? "Completed"
                : s.status === "FAILED"
                  ? "Failed"
                  : "Pending";

            return (
              <div className="scan-item" key={s.id}>
                <div className="scan-item-top">
                  <div className="scan-item-repo">
                    <div className="scan-item-repo-line">
                      <span>{s.repositoryFullName} @</span>
                      <code className="scan-branch-pill">{s.branch}</code>
                    </div>
                    <div className="scan-item-meta">
                      {s.filesScanned} files scanned &middot; {s.filesSkipped} skipped
                    </div>
                  </div>

                  <div className="scan-item-refs">
                    <div className="scan-refs-header">
                      <span>{s.totalReferences} references</span>
                      <span>
                        {s.matchedReferences} matched &middot; {s.unmatchedReferences} unmatched
                      </span>
                    </div>
                    <div
                      className="scan-progress-track"
                      role="progressbar"
                      aria-valuenow={matchedPct}
                      aria-valuemin={0}
                      aria-valuemax={100}
                    >
                      {matchedPct > 0 && (
                        <div
                          className="scan-progress-matched"
                          style={{ width: `${matchedPct}%` }}
                        />
                      )}
                      {unmatchedPct > 0 && (
                        <div
                          className="scan-progress-unmatched"
                          style={{ width: `${unmatchedPct}%` }}
                        />
                      )}
                    </div>
                  </div>

                  <div className="scan-item-status">
                    <span className={`scan-status-pill ${statusKind}`}>
                      <span className="status-dot" />
                      {statusLabel}
                    </span>
                    {s.status === "FAILED" && s.errorMessage && (
                      <div className="scan-item-error">{s.errorMessage}</div>
                    )}
                  </div>
                </div>

                <div className="scan-item-actions">
                  <button
                    className="secondary"
                    onClick={() => void handleInspectScan(s.id)}
                  >
                    View Report
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {scans.length > 1 && (
        <button
          type="button"
          className="link-button"
          aria-expanded={historyExpanded}
          onClick={() => setHistoryExpanded((expanded) => !expanded)}
        >
          {historyExpanded ? "Show latest scan only" : `Show ${scans.length - 1} previous scans`}
        </button>
      )}

      {(page > 0 || scans.length === SCANS_PAGE_SIZE) && (
        <div
          className="row"
          style={{ justifyContent: "space-between", marginTop: "0.75rem", marginBottom: 0 }}
        >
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
    </section>
  );
}
