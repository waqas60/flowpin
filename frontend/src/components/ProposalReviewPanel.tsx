import { useState } from "react";
import type { FlagCleanupProposal, ScanImpact, StaleFlagCandidate } from "../types/api";
import { ConfirmDialog } from "./ConfirmDialog";
import { StatusAlert } from "./StatusBanner";

interface ProposalReviewPanelProps {
  proposal: FlagCleanupProposal;
  staleCandidate?: StaleFlagCandidate;
  impactGroup?: ScanImpact["impacts"][number];
  busy?: boolean;
  error?: string | null;
  onApproveAndOpenPr: (id: string) => Promise<void>;
  onReject: (id: string) => Promise<void>;
  onRegenerate: (id: string) => Promise<void>;
  onClose: () => void;
}

function sanitizeBranchSlug(flagName: string): string {
  const slug = flagName
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9_.-]+/g, "-")
    .replace(/\.{2,}/g, "-")
    .replace(/[.-]+$/, "")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return slug || "flag";
}

export function ProposalReviewPanel({
  proposal,
  staleCandidate,
  impactGroup,
  busy = false,
  error = null,
  onApproveAndOpenPr,
  onReject,
  onRegenerate,
  onClose,
}: ProposalReviewPanelProps) {
  const [confirmOpen, setConfirmOpen] = useState(false);

  const canApprove =
    (proposal.status === "NEEDS_REVIEW" || proposal.status === "DRAFT") &&
    Boolean(proposal.testResults?.syntaxValid) &&
    proposal.testResults?.status !== "failed";

  const branchName = `flowpin/remove-flag-${sanitizeBranchSlug(proposal.flagName)}`;
  const touchedFileCount = new Set(proposal.edits.map((e) => e.filePath)).size;

  const statusTone =
    proposal.status === "PR_OPENED" || proposal.status === "APPROVED"
      ? "ok"
      : proposal.status === "NEEDS_MANUAL_REVIEW" ||
          proposal.status === "FAILED" ||
          proposal.status === "STALE" ||
          proposal.status === "REJECTED"
        ? "err"
        : "warn";

  return (
    <div className="proposal-panel" role="region" aria-label="Cleanup PR Proposal Review">
      <div className="proposal-header">
        <div>
          <div className="row" style={{ marginBottom: "0.25rem" }}>
            <h4 style={{ margin: 0 }}>
              Cleanup PR Proposal — <code className="pill-code">{proposal.flagName}</code>
            </h4>
            <span className={`scan-status-pill ${statusTone}`}>
              <span className="status-dot" />
              {proposal.status}
            </span>
            <span className="ai-label-pill">Confidence: {proposal.confidence}</span>
          </div>
          <div className="muted" style={{ fontSize: "0.82rem" }}>
            Base: <code>{proposal.branchBase}</code> @{" "}
            <code>{proposal.baseCommitSha.slice(0, 10)}</code> · Target branch:{" "}
            <code>{branchName}</code>
          </div>
        </div>
        <button type="button" className="secondary" onClick={onClose}>
          Close Proposal
        </button>
      </div>

      {error && <StatusAlert kind="error" message={error} />}
      {proposal.error && (
        <StatusAlert
          kind="error"
          message={`Validation / Workflow note: ${proposal.error}`}
        />
      )}

      {proposal.prUrl && (
        <div className="proposal-pr-banner">
          <span>
            Pull Request #{proposal.prNumber ?? ""} opened (never auto-merged; Flagsmith unchanged):
          </span>
          <a
            href={proposal.prUrl}
            target="_blank"
            rel="noreferrer"
            className="action-link"
          >
            Open PR #{proposal.prNumber ?? ""} on GitHub ↗
          </a>
        </div>
      )}

      <div className="proposal-grid">
        <div className="proposal-box">
          <div className="proposal-box-head">
            <span className="ai-label-pill">AI-generated summary</span>
            <span className="muted" style={{ fontSize: "0.76rem" }}>
              Review carefully before approving
            </span>
          </div>
          <p style={{ margin: "0.45rem 0 0", fontSize: "0.88rem", lineHeight: 1.5 }}>
            {proposal.summary}
          </p>

          {proposal.riskNotes.length > 0 && (
            <div style={{ marginTop: "0.75rem" }}>
              <div className="impact-group-label">AI Risk Notes</div>
              <ul className="proposal-list">
                {proposal.riskNotes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="proposal-box">
          <div className="proposal-box-head">
            <span className="deterministic-pill">Deterministic evidence</span>
          </div>
          {staleCandidate ? (
            <p style={{ margin: "0.45rem 0 0", fontSize: "0.86rem", lineHeight: 1.45 }}>
              {staleCandidate.evidence.reason}
            </p>
          ) : (
            <p style={{ margin: "0.45rem 0 0", fontSize: "0.86rem" }}>
              {touchedFileCount} file(s) targeted for edits.
            </p>
          )}

          {impactGroup && (
            <div style={{ marginTop: "0.65rem", fontSize: "0.82rem" }}>
              <div>
                <strong>Direct files ({impactGroup.directFiles.length}):</strong>{" "}
                {impactGroup.directFiles.map((f) => (
                  <code key={f} style={{ marginRight: "0.35rem" }}>
                    {f}
                  </code>
                ))}
              </div>
              <div style={{ marginTop: "0.25rem" }}>
                <strong>Inferred dependents ({impactGroup.inferredImpactedFiles.length}):</strong>{" "}
                {impactGroup.inferredImpactedFiles.length === 0
                  ? "none"
                  : impactGroup.inferredImpactedFiles.map((f) => (
                      <code key={f.filePath} style={{ marginRight: "0.35rem" }}>
                        {f.filePath} (d{f.depth})
                      </code>
                    ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Deterministic Validation & Test Results */}
      <div className="proposal-box" style={{ marginTop: "0.85rem" }}>
        <div className="proposal-box-head">
          <span className="deterministic-pill">Deterministic validation &amp; tests</span>
          {proposal.testResults && (
            <span
              className={`scan-status-pill ${
                proposal.testResults.status === "passed"
                  ? "ok"
                  : proposal.testResults.status === "failed"
                    ? "err"
                    : "warn"
              }`}
            >
              <span className="status-dot" />
              Tests: {proposal.testResults.status}
            </span>
          )}
        </div>
        {proposal.testResults ? (
          <div style={{ marginTop: "0.45rem", fontSize: "0.84rem" }}>
            <div>
              Syntax check:{" "}
              <strong>
                {proposal.testResults.syntaxValid ? "Passed" : "Failed"}
              </strong>{" "}
              · Duration: {proposal.testResults.durationMs}ms · Target repository tests were not run. Syntax check only.
            </div>
            {proposal.testResults.output && (
              <pre className="proposal-test-log">{proposal.testResults.output}</pre>
            )}
          </div>
        ) : (
          <div className="muted" style={{ marginTop: "0.35rem" }}>
            Target repository tests were not run. Syntax check only.
          </div>
        )}
      </div>

      {/* Unified Diff */}
      <div style={{ marginTop: "0.95rem" }}>
        <div className="impact-group-label">Unified Diff Preview</div>
        {proposal.diff ? (
          <pre className="proposal-diff">
            {proposal.diff.split("\n").map((line, idx) => {
              const cls = line.startsWith("+") && !line.startsWith("+++")
                ? "diff-add"
                : line.startsWith("-") && !line.startsWith("---")
                  ? "diff-del"
                  : line.startsWith("@@")
                    ? "diff-hunk"
                    : "";
              return (
                <div key={idx} className={cls}>
                  {line}
                </div>
              );
            })}
          </pre>
        ) : (
          <div className="muted">No diff generated (manual review required).</div>
        )}
      </div>

      {/* Human Approval Gate Actions */}
      <div className="proposal-actions">
        <button
          type="button"
          disabled={busy || !canApprove}
          onClick={() => setConfirmOpen(true)}
        >
          {busy ? "Working..." : "Approve & Open PR"}
        </button>
        <button
          type="button"
          className="secondary"
          disabled={busy || proposal.status === "PR_OPENED" || proposal.status === "REJECTED"}
          onClick={() => void onReject(proposal.id)}
        >
          Reject
        </button>
        <button
          type="button"
          className="secondary"
          disabled={busy || proposal.status === "PR_OPENED"}
          onClick={() => void onRegenerate(proposal.id)}
        >
          Regenerate
        </button>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        title="Approve & Open Pull Request"
        message={`Create branch ${branchName}, commit ${touchedFileCount} file(s), open a PR. Nothing is merged. No Flagsmith changes are made.`}
        confirmLabel="Approve & Open PR"
        onConfirm={() => {
          setConfirmOpen(false);
          void onApproveAndOpenPr(proposal.id);
        }}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
}
