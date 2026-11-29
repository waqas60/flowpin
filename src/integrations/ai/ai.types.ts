export interface AiCompletionRequest {
  systemPrompt: string;
  userPrompt: string;
}

export interface AiCompletionResponse {
  rawText: string;
  model: string;
}

export interface AiClient {
  proposeFlagRemoval(input: AiCompletionRequest): Promise<AiCompletionResponse>;
}

export interface AiEditProposal {
  filePath: string;
  originalSnippet: string;
  replacementSnippet: string;
  rationale: string;
}

export interface AiProposalPayload {
  flagName: string;
  winningBranch: "enabled" | "disabled";
  summary: string;
  riskNotes: string[];
  edits: AiEditProposal[];
}
