import { createTwoFilesPatch } from "diff";
import ts from "typescript";
import type { AiProposalPayload } from "../integrations/ai/ai.types.js";
import type { ProposalEditDto, ProposalTestResultsDto } from "../types/proposal.js";

function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0;
  let count = 0;
  let pos = 0;
  while (true) {
    const idx = haystack.indexOf(needle, pos);
    if (idx === -1) break;
    count += 1;
    pos = idx + needle.length;
  }
  return count;
}

function getScriptKind(filePath: string): ts.ScriptKind | null {
  const lower = filePath.toLowerCase();
  if (lower.endsWith(".tsx")) return ts.ScriptKind.TSX;
  if (lower.endsWith(".ts") || lower.endsWith(".mts") || lower.endsWith(".cts")) {
    return ts.ScriptKind.TS;
  }
  if (lower.endsWith(".jsx")) return ts.ScriptKind.JSX;
  if (lower.endsWith(".js") || lower.endsWith(".mjs") || lower.endsWith(".cjs")) {
    return ts.ScriptKind.JS;
  }
  return null;
}

export function checkSyntaxForPatchedFiles(
  patchedFiles: Map<string, string>
): { syntaxValid: boolean; syntaxErrors: string[] } {
  const syntaxErrors: string[] = [];

  for (const [filePath, content] of patchedFiles.entries()) {
    const kind = getScriptKind(filePath);
    if (kind === null) continue;

    const sourceFile = ts.createSourceFile(
      filePath,
      content,
      ts.ScriptTarget.Latest,
      true,
      kind
    );
    const diagnostics =
      (sourceFile as unknown as { parseDiagnostics?: ts.Diagnostic[] }).parseDiagnostics ??
      [];
    for (const diag of diagnostics) {
      const msg = ts.flattenDiagnosticMessageText(diag.messageText, " ");
      const pos =
        diag.start !== undefined
          ? sourceFile.getLineAndCharacterOfPosition(diag.start)
          : null;
      const loc = pos ? `:${pos.line + 1}:${pos.character + 1}` : "";
      syntaxErrors.push(`${filePath}${loc} - ${msg}`);
    }
  }

  return {
    syntaxValid: syntaxErrors.length === 0,
    syntaxErrors,
  };
}

export interface TargetTestRunnerInput {
  patchedFiles: Map<string, string>;
  extraFiles?: Map<string, string>;
  timeoutMs?: number;
  runTargetTestsEnabled?: boolean;
}

export async function runSandboxedValidationTests({
  patchedFiles,
}: TargetTestRunnerInput): Promise<ProposalTestResultsDto> {
  const startedAt = Date.now();
  const { syntaxValid, syntaxErrors } = checkSyntaxForPatchedFiles(patchedFiles);

  if (!syntaxValid) {
    return {
      ran: false,
      status: "failed",
      syntaxValid: false,
      syntaxErrors,
      durationMs: Date.now() - startedAt,
      command: null,
      output: syntaxErrors.join("\n"),
      reason: "TypeScript/JavaScript syntax check failed on patched files.",
    };
  }

  return {
    ran: false,
    status: "skipped",
    syntaxValid: true,
    syntaxErrors: [],
    durationMs: Date.now() - startedAt,
    command: null,
    output: "",
    reason: "Target repository tests were not run. Syntax check only.",
  };
}

export interface GroundedValidationResult {
  valid: boolean;
  hallucinationErrors: string[];
  edits: ProposalEditDto[];
  patchedFiles: Map<string, string>;
  diff: string;
}

export function validateAndApplyProposalEdits({
  expectedFlagName,
  proposal,
  allowedFiles,
  fileContents,
}: {
  expectedFlagName: string;
  proposal: AiProposalPayload;
  allowedFiles: Set<string>;
  fileContents: Map<string, string>;
}): GroundedValidationResult {
  const hallucinationErrors: string[] = [];

  if (proposal.flagName !== expectedFlagName) {
    hallucinationErrors.push(
      `Proposal flagName "${proposal.flagName}" does not match target flag "${expectedFlagName}".`
    );
  }

  if (proposal.edits.length === 0) {
    hallucinationErrors.push("AI proposal produced zero file edits.");
  }

  const workingContents = new Map<string, string>();
  for (const [fp, content] of fileContents.entries()) {
    workingContents.set(fp, content);
  }

  const appliedEdits: ProposalEditDto[] = [];

  for (const edit of proposal.edits) {
    if (!allowedFiles.has(edit.filePath)) {
      hallucinationErrors.push(
        `Edit targets file "${edit.filePath}", which is not in the flag's allowed direct/inferred file set.`
      );
      continue;
    }

    const currentContent = workingContents.get(edit.filePath);
    if (currentContent === undefined) {
      hallucinationErrors.push(`File content unavailable for "${edit.filePath}".`);
      continue;
    }

    const occurrences = countOccurrences(currentContent, edit.originalSnippet);
    if (occurrences === 0) {
      hallucinationErrors.push(
        `originalSnippet for "${edit.filePath}" was not found in the file.`
      );
      continue;
    }
    if (occurrences > 1) {
      hallucinationErrors.push(
        `originalSnippet for "${edit.filePath}" matched ${occurrences} locations (must be unique).`
      );
      continue;
    }

    const nextContent = currentContent.replace(
      edit.originalSnippet,
      edit.replacementSnippet
    );
    workingContents.set(edit.filePath, nextContent);
    appliedEdits.push({
      filePath: edit.filePath,
      originalSnippet: edit.originalSnippet,
      replacementSnippet: edit.replacementSnippet,
      rationale: edit.rationale,
    });
  }

  const patchedFiles = new Map<string, string>();
  const diffChunks: string[] = [];

  for (const [filePath, origContent] of fileContents.entries()) {
    const nextContent = workingContents.get(filePath);
    if (nextContent !== undefined && nextContent !== origContent) {
      patchedFiles.set(filePath, nextContent);
      diffChunks.push(
        createTwoFilesPatch(
          `a/${filePath}`,
          `b/${filePath}`,
          origContent,
          nextContent,
          "base",
          "proposed"
        )
      );
    }
  }

  return {
    valid: hallucinationErrors.length === 0 && patchedFiles.size > 0,
    hallucinationErrors,
    edits: appliedEdits,
    patchedFiles,
    diff: diffChunks.join("\n"),
  };
}
