export type ProposalStatusValue =
  | "DRAFT"
  | "NEEDS_REVIEW"
  | "NEEDS_MANUAL_REVIEW"
  | "APPROVED"
  | "REJECTED"
  | "PR_OPENED"
  | "FAILED"
  | "STALE";

export interface ProposalEditDto {
  filePath: string;
  originalSnippet: string;
  replacementSnippet: string;
  rationale: string;
}

export interface ProposalTestResultsDto {
  ran: boolean;
  status: "passed" | "failed" | "skipped";
  syntaxValid: boolean;
  syntaxErrors: string[];
  durationMs: number;
  command: string | null;
  output: string;
  reason: string;
}

export interface FlagCleanupProposalDto {
  id: string;
  userId: string;
  repositoryId: number;
  repositoryFullName: string;
  scanId: string;
  flagName: string;
  branchBase: string;
  baseCommitSha: string;
  status: ProposalStatusValue;
  confidence: string;
  summary: string;
  riskNotes: string[];
  edits: ProposalEditDto[];
  diff: string;
  testResults: ProposalTestResultsDto | null;
  approvedByUserId: string | null;
  approvedAt: string | null;
  prUrl: string | null;
  prNumber: number | null;
  error: string | null;
  createdAt: string;
  updatedAt: string;
}
