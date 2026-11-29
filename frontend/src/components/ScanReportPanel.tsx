import { useEffect, useRef, useState } from "react";
import { flowpinApi } from "../api/flowpinApi";
import type { FlagCleanupProposal, ScanDetail, ScanImpact } from "../types/api";
import {
  TERM_EXPLANATIONS,
  buildGitHubFileUrl,
  buildOverviewSummary,
  computeReportStats,
  describeDetectionMethod,
} from "../utils/scanReportHelpers";
import { InfoTooltip } from "./InfoTooltip";
import { ProposalReviewPanel } from "./ProposalReviewPanel";
import { EmptyState, StatusAlert } from "./StatusBanner";

interface ScanReportPanelProps {
  scan: ScanDetail;
  impact: ScanImpact | null;
  focusKey?: number;
  onClose: () => void;
}

export function ScanReportPanel({
  scan,
  impact,
  focusKey,
  onClose,
}: ScanReportPanelProps) {
  const panelRef = useRef<HTMLElement>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [matchFilter, setMatchFilter] = useState<"all" | "matched" | "unmatched">("all");
  const [expandedFlags, setExpandedFlags] = useState<Record<string, boolean>>({});
  const [activeProposal, setActiveProposal] = useState<FlagCleanupProposal | null>(null);
  const [proposalBusy, setProposalBusy] = useState(false);
  const [proposalError, setProposalError] = useState<string | null>(null);

  useEffect(() => {
    setActiveProposal(null);
    setProposalError(null);
    void flowpinApi
      .listProposals({ scanId: scan.id })
      .then((list) => {
        if (list[0]) setActiveProposal(list[0]);
      })
      .catch(() => {});
  }, [scan.id]);

  async function handleDraftProposal(flagName: string) {
    setProposalBusy(true);
    setProposalError(null);
    try {
      const proposal = await flowpinApi.createProposal({
        scanId: scan.id,
        flagName,
      });
      setActiveProposal(proposal);
    } catch (err) {
      setProposalError(err instanceof Error ? err.message : "Failed to draft cleanup PR");
    } finally {
      setProposalBusy(false);
    }
  }

  async function handleApproveAndOpenPr(proposalId: string) {
    setProposalBusy(true);
    setProposalError(null);
    try {
      const updated = await flowpinApi.approveProposal(proposalId);
      setActiveProposal(updated);
    } catch (err) {
      setProposalError(err instanceof Error ? err.message : "Failed to approve and open PR");
    } finally {
      setProposalBusy(false);
    }
  }

  async function handleRejectProposal(proposalId: string) {
    setProposalBusy(true);
    setProposalError(null);
    try {
      const updated = await flowpinApi.rejectProposal(proposalId);
      setActiveProposal(updated);
    } catch (err) {
      setProposalError(err instanceof Error ? err.message : "Failed to reject proposal");
    } finally {
      setProposalBusy(false);
    }
  }

  async function handleRegenerateProposal(proposalId: string) {
    setProposalBusy(true);
    setProposalError(null);
    try {
      const updated = await flowpinApi.regenerateProposal(proposalId);
      setActiveProposal(updated);
    } catch (err) {
      setProposalError(err instanceof Error ? err.message : "Failed to regenerate proposal");
    } finally {
      setProposalBusy(false);
    }
  }

  useEffect(() => {
    const el = panelRef.current;
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "start" });
    el.focus({ preventScroll: true });
  }, [scan.id, focusKey]);

  const stats = computeReportStats(scan);
  const overview = buildOverviewSummary(scan);

  const filteredResults = scan.results.filter((r) => {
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

  function toggleFlagExpanded(flagName: string) {
    setExpandedFlags((prev) => ({
      ...prev,
      [flagName]: !prev[flagName],
    }));
  }

  return (
    <section
      ref={panelRef}
      tabIndex={-1}
      className="card report-panel"
      aria-label="Scan Report"
      style={{ marginTop: "1.25rem", scrollMarginTop: "1.25rem" }}
    >
      {/* Header */}
      <div className="report-header">
        <div>
          <h2 style={{ margin: 0 }}>Scan Report — {scan.repositoryFullName}</h2>
          <div className="muted" style={{ marginTop: "0.25rem" }}>
            Branch: <code>{scan.branch}</code> · Commit:{" "}
            <code>{scan.commitSha ? scan.commitSha.slice(0, 10) : "unavailable"}</code> ·{" "}
            Files scanned: <strong>{stats.filesScanned}</strong>
          </div>

          {scan.scanPath && (
            <StatusAlert
              kind="info"
              message={`Scanned only ${scan.scanPath}; flags used elsewhere in the repo are not counted.`}
            />
          )}
        </div>
        <button type="button" className="secondary" onClick={onClose}>
          Close Report
        </button>
      </div>

      {/* 1. Report Overview */}
      <div
        className={`report-overview-box ${overview.attentionRequired ? "warn" : "ok"}`}
        role="region"
        aria-label="Report Overview"
      >
        <div className="report-overview-header">
          <span className={`scan-status-pill ${overview.attentionRequired ? "warn" : "ok"}`}>
            <span className="status-dot" />
            {overview.attentionRequired ? "Needs review" : "All matched"}
          </span>
          <span className="muted" style={{ fontSize: "0.82rem" }}>
            Matching compares code references against flags in your connected Flagsmith environment.
          </span>
        </div>
        <p className="report-overview-lead">{overview.headline}</p>
        <p className="report-overview-sub">{overview.matchingNote}</p>
      </div>

      {/* 2 & 3. Summary Cards */}
      <div className="report-stats-grid">
        <div className="stat-card">
          <div className="stat-label-row">
            <span className="stat-label">Total References</span>
            <InfoTooltip label="Reference" text={TERM_EXPLANATIONS.reference} />
          </div>
          <div className="stat-value">{stats.totalReferences}</div>
          <div className="stat-hint">All code locations using a feature flag</div>
        </div>

        <div className="stat-card">
          <div className="stat-label-row">
            <span className="stat-label">Matched References</span>
            <InfoTooltip label="Matched" text={TERM_EXPLANATIONS.matched} />
          </div>
          <div className="stat-value" style={{ color: "var(--ok-text)" }}>
            {stats.matchedReferences}
          </div>
          <div className="stat-hint">Found in your Flagsmith environment</div>
        </div>

        <div className="stat-card">
          <div className="stat-label-row">
            <span className="stat-label">Unmatched References</span>
            <InfoTooltip label="Unmatched" text={TERM_EXPLANATIONS.unmatched} />
          </div>
          <div className="stat-value" style={{ color: "var(--warn-text)" }}>
            {stats.unmatchedReferences}
          </div>
          <div className="stat-hint">Not in Flagsmith (does not mean broken)</div>
        </div>

        <div className="stat-card">
          <div className="stat-label-row">
            <span className="stat-label">Unique Feature Flags</span>
          </div>
          <div className="stat-value">{stats.uniqueFlagsCount}</div>
          <div className="stat-hint">
            Distinct flags across {stats.totalReferences}{" "}
            {stats.totalReferences === 1 ? "reference" : "references"}
          </div>
        </div>

        <div className="stat-card">
          <div className="stat-label-row">
            <span className="stat-label">Files Scanned</span>
          </div>
          <div className="stat-value">{stats.filesScanned}</div>
          <div className="stat-hint">
            {scan.skippedBreakdown
              ? `${scan.skippedBreakdown.excluded} excluded · ${scan.skippedBreakdown.tooLarge} too large · ${scan.skippedBreakdown.overCap} over cap`
              : `${stats.filesSkipped} ${stats.filesSkipped === 1 ? "file" : "files"} skipped`}
          </div>
        </div>
      </div>

      {scan.flagsmithStatus && scan.flagsmithStatus !== "connected" && (
        <StatusAlert
          kind="info"
          message={
            scan.flagsmithStatus === "not_connected"
              ? "Flagsmith was not connected for your account during this scan, so references could not be matched against live flags."
              : "Flagsmith was temporarily unavailable during this scan; references are shown as unmatched."
          }
        />
      )}

      {/* Stale & Unused Flags */}
      <div className="report-section">
        <div className="report-section-head">
          <div>
            <h3>Stale &amp; unused flags</h3>
            <p className="muted" style={{ margin: "0.2rem 0 0" }}>
              Flags enabled identically across all Flagsmith environments or defined with zero code references.
            </p>
          </div>
        </div>

        {proposalError && !activeProposal && (
          <StatusAlert kind="error" message={proposalError} onDismiss={() => setProposalError(null)} />
        )}

        {(!scan.staleCandidates || scan.staleCandidates.length === 0) &&
        (!scan.unusedFlags || scan.unusedFlags.length === 0) ? (
          <EmptyState label="No stale or unused flags detected for this scan." />
        ) : (
          <div className="stale-unused-grid">
            {(scan.staleCandidates ?? []).map((candidate) => (
              <div className="candidate-card" key={`stale-${candidate.flagName}`}>
                <div className="candidate-card-head">
                  <div className="row" style={{ marginBottom: 0 }}>
                    <code className="pill-code">{candidate.flagName}</code>
                    <span className="scan-status-pill warn">
                      <span className="status-dot" />
                      Stale candidate ({candidate.winningBranch})
                    </span>
                    <span className="ai-label-pill">
                      Confidence: {candidate.confidence}
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={proposalBusy}
                    onClick={() => void handleDraftProposal(candidate.flagName)}
                  >
                    {proposalBusy ? "Drafting..." : "Draft cleanup PR"}
                  </button>
                </div>
                <p className="candidate-reason">{candidate.evidence.reason}</p>
                <div className="candidate-meta">
                  <span>
                    <strong>Files ({candidate.evidence.files.length}):</strong>{" "}
                    {candidate.evidence.files.map((f) => (
                      <code key={f} style={{ marginRight: "0.35rem" }}>
                        {f}
                      </code>
                    ))}
                  </span>
                  <span>
                    <strong>Environments checked:</strong>{" "}
                    {candidate.evidence.environmentsChecked
                      .map((e) => `${e.name}: ${e.enabled ? "enabled" : "disabled"}`)
                      .join(" · ")}
                  </span>
                </div>
              </div>
            ))}

            {(scan.unusedFlags ?? []).map((unused) => (
              <div className="candidate-card" key={`unused-${unused.flagName}`}>
                <div className="candidate-card-head">
                  <div className="row" style={{ marginBottom: 0 }}>
                    <code className="pill-code">{unused.flagName}</code>
                    <span className="scan-status-pill ok">
                      <span className="status-dot" />
                      Unused in code
                    </span>
                    <span className="ai-label-pill">Confidence: {unused.confidence}</span>
                  </div>
                </div>
                <p className="candidate-reason">{unused.evidence.reason}</p>
                <p className="candidate-reason" title="Unused flags have no code cleanup PR">
                  No code references found. Remove this flag in Flagsmith manually after review.
                </p>
                <button type="button" disabled title="Unused flags do not create code PRs">
                  No code PR
                </button>
              </div>
            ))}
          </div>
        )}

        {activeProposal && (
          <ProposalReviewPanel
            proposal={activeProposal}
            staleCandidate={scan.staleCandidates?.find(
              (c) => c.flagName === activeProposal.flagName
            )}
            impactGroup={impact?.impacts.find(
              (g) => g.flagName === activeProposal.flagName
            )}
            busy={proposalBusy}
            error={proposalError}
            onApproveAndOpenPr={handleApproveAndOpenPr}
            onReject={handleRejectProposal}
            onRegenerate={handleRegenerateProposal}
            onClose={() => setActiveProposal(null)}
          />
        )}
      </div>

      {/* Dynamic flag warnings */}
      {scan.dynamicWarnings && scan.dynamicWarnings.length > 0 && (
        <div className="report-section">
          <h3>Dynamic flag references we could not resolve</h3>
          <p className="muted" style={{ margin: "0.2rem 0 0.65rem" }}>
            These calls pass a variable or expression instead of a literal flag name, so FlowPin cannot safely map or remove them automatically.
          </p>
          <ul className="impact-file-list">
            {scan.dynamicWarnings.map((w, idx) => (
              <li key={`${w.filePath}:${w.lineNumber}:${idx}`} className="impact-file-row">
                <span className="impact-kind-tag inferred">Dynamic</span>
                <code>
                  {w.filePath}:{w.lineNumber}
                </code>
                <span className="muted">
                  Expression: <code>{w.expression}</code>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* 4. Discovered Flag References */}
      <div className="report-section">
        <div className="report-section-head">
          <div>
            <h3>
              Discovered Flag References ({filteredResults.length} of {scan.results.length})
            </h3>
            <p className="muted" style={{ margin: "0.2rem 0 0" }}>
              Every location in source code where a feature flag is checked or read.
            </p>
          </div>
        </div>

        <div className="row" style={{ marginTop: "0.75rem" }}>
          <input
            type="search"
            aria-label="Search flag references"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by flag name or file path..."
            style={{ flex: 1, minWidth: "200px" }}
          />
          <select
            aria-label="Filter by Flagsmith status"
            value={matchFilter}
            onChange={(e) =>
              setMatchFilter(e.target.value as "all" | "matched" | "unmatched")
            }
          >
            <option value="all">All statuses</option>
            <option value="matched">Matched only</option>
            <option value="unmatched">Unmatched only</option>
          </select>
        </div>

        {scan.results.length === 0 ? (
          <EmptyState label="No feature flag references were found in the scanned files." />
        ) : filteredResults.length === 0 ? (
          <EmptyState label="No flag references match your current search or filter." />
        ) : (
          <div className="table-wrap report-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Feature Flag</th>
                  <th>Source Location</th>
                  <th>Detection Method</th>
                  <th>
                    <span className="th-with-tip">
                      Flagsmith Status
                      <InfoTooltip
                        label="Matched vs. Unmatched"
                        text={`${TERM_EXPLANATIONS.matched} ${TERM_EXPLANATIONS.unmatched}`}
                      />
                    </span>
                  </th>
                  <th>Available Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredResults.map((r) => {
                  const githubUrl = buildGitHubFileUrl(
                    scan.repositoryFullName,
                    scan.commitSha,
                    r.filePath,
                    r.lineNumber
                  );
                  const methodInfo = describeDetectionMethod(r.pattern);

                  return (
                    <tr key={r.id}>
                      <td>
                        <code className="pill-code">{r.flagName}</code>
                      </td>
                      <td>
                        {githubUrl ? (
                          <a
                            href={githubUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="source-link"
                            title={`Open ${r.filePath} at line ${r.lineNumber} on GitHub`}
                          >
                            <code>
                              {r.filePath}:{r.lineNumber}
                            </code>
                          </a>
                        ) : (
                          <code>
                            {r.filePath}:{r.lineNumber}
                          </code>
                        )}
                      </td>
                      <td>
                        <span className="method-cell">
                          <span>{methodInfo.label}</span>
                          <InfoTooltip label={methodInfo.label} text={methodInfo.description} />
                        </span>
                      </td>
                      <td>
                        <span className={`scan-status-pill ${r.matched ? "ok" : "warn"}`}>
                          <span className="status-dot" />
                          {r.matched ? "Matched" : "Unmatched"}
                        </span>
                      </td>
                      <td>
                        {githubUrl ? (
                          <a
                            href={githubUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="action-link"
                          >
                            View on GitHub ↗
                          </a>
                        ) : (
                          <span className="muted" style={{ fontSize: "0.82rem" }}>
                            Commit link unavailable
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 5. Dependency Impact Analysis */}
      <div className="report-section">
        <div className="report-section-head">
          <div>
            <h3>Dependency Impact Analysis</h3>
            <p className="muted" style={{ margin: "0.2rem 0 0" }}>
              Answers: <em>“If I change or remove this feature flag, which parts of the codebase might be affected?”</em>
            </p>
          </div>
        </div>

        <div className="impact-legend-box">
          <span>
            <strong>Direct files</strong>{" "}
            <InfoTooltip label="Direct dependency" text={TERM_EXPLANATIONS.directDependency} />{" "}
            contain the feature flag reference.{" "}
            <strong>Inferred files</strong>{" "}
            <InfoTooltip label="Inferred dependency" text={TERM_EXPLANATIONS.inferredDependency} />{" "}
            may depend on those files based on analyzed dependency relationships (
            <span className="nowrap">
              depth <InfoTooltip label="Dependency depth (d1, d2)" text={TERM_EXPLANATIONS.dependencyDepth} />
            </span>
            ). Inferred dependencies are not guaranteed runtime dependencies.
          </span>
        </div>

        {!impact || impact.impacts.length === 0 ? (
          <EmptyState label="No dependency impact graph is available for this scan." />
        ) : (
          <div className="impact-list">
            {impact.impacts.map((group) => {
              const isExpanded = Boolean(expandedFlags[group.flagName]);
              return (
                <div className="impact-card" key={group.flagName}>
                  <button
                    type="button"
                    className="impact-card-toggle"
                    aria-expanded={isExpanded}
                    onClick={() => toggleFlagExpanded(group.flagName)}
                  >
                    <div className="impact-card-title">
                      <code className="pill-code">{group.flagName}</code>
                      <span className={`scan-status-pill ${group.matched ? "ok" : "warn"}`}>
                        <span className="status-dot" />
                        {group.matched ? "Matched" : "Unmatched"}
                      </span>
                    </div>
                    <div className="impact-card-counts">
                      <span className="impact-count-chip direct">
                        {group.directFiles.length} direct
                      </span>
                      <span className="impact-count-chip inferred">
                        {group.inferredImpactedFiles.length} inferred
                      </span>
                      <span className="impact-chevron" aria-hidden="true">
                        {isExpanded ? "▾" : "▸"}
                      </span>
                    </div>
                  </button>

                  {isExpanded && (
                    <div className="impact-card-body">
                      <div className="impact-group">
                        <div className="impact-group-label">
                          Directly affected files ({group.directFiles.length})
                        </div>
                        {group.directFiles.length === 0 ? (
                          <div className="muted">None recorded</div>
                        ) : (
                          <ul className="impact-file-list">
                            {group.directFiles.map((filePath) => {
                              const fileUrl = buildGitHubFileUrl(
                                scan.repositoryFullName,
                                scan.commitSha,
                                filePath
                              );
                              return (
                                <li key={filePath} className="impact-file-row">
                                  <span className="impact-kind-tag direct">Direct</span>
                                  {fileUrl ? (
                                    <a
                                      href={fileUrl}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="source-link"
                                    >
                                      <code>{filePath}</code>
                                    </a>
                                  ) : (
                                    <code>{filePath}</code>
                                  )}
                                </li>
                              );
                            })}
                          </ul>
                        )}
                      </div>

                      <div className="impact-group">
                        <div className="impact-group-label">
                          Inferred dependent files ({group.inferredImpactedFiles.length})
                        </div>
                        {group.inferredImpactedFiles.length === 0 ? (
                          <div className="muted">
                            No inferred dependent files were detected for this flag.
                          </div>
                        ) : (
                          <ul className="impact-file-list">
                            {group.inferredImpactedFiles.map((dep) => {
                              const depUrl = buildGitHubFileUrl(
                                scan.repositoryFullName,
                                scan.commitSha,
                                dep.filePath
                              );
                              return (
                                <li key={dep.filePath} className="impact-file-row">
                                  <span className="impact-kind-tag inferred">
                                    Inferred · d{dep.depth}
                                  </span>
                                  <div className="impact-file-main">
                                    {depUrl ? (
                                      <a
                                        href={depUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="source-link"
                                      >
                                        <code>{dep.filePath}</code>
                                      </a>
                                    ) : (
                                      <code>{dep.filePath}</code>
                                    )}
                                    {dep.via.length > 0 && (
                                      <div className="impact-via">
                                        Why included: depends on{" "}
                                        {dep.via.map((v, idx) => (
                                          <span key={v}>
                                            {idx > 0 ? " → " : ""}
                                            <code>{v}</code>
                                          </span>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                </li>
                              );
                            })}
                          </ul>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
