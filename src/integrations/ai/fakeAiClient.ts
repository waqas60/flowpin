import type { AiClient, AiProposalPayload } from "./ai.types.js";

/**
 * Deterministic built-in AI client for DEMO_MODE=true and offline testing.
 * Inspects the provided file blocks in userPrompt and produces a valid, grounded JSON proposal.
 */
export function createFakeAiClient(): AiClient {
  return {
    async proposeFlagRemoval({ userPrompt }) {
      const flagMatch = /TARGET_FLAG:\s*([A-Za-z0-9_.-]+)/.exec(userPrompt);
      const flagName = flagMatch?.[1] ?? "legacy_checkout";

      if (
        flagName === "legacy_checkout" &&
        userPrompt.includes("src/checkout.ts") &&
        userPrompt.includes("src/cart.ts")
      ) {
        const payload: AiProposalPayload = {
          flagName: "legacy_checkout",
          winningBranch: "enabled",
          summary:
            "Remove stale flag `legacy_checkout` (enabled across all Flagsmith environments) and keep the enabled branch in src/checkout.ts and src/cart.ts.",
          riskNotes: [
            "Verify downstream callers in src/index.ts expect the enabled 'Legacy Checkout' label before merging.",
            "No Flagsmith flag definitions are modified by this PR.",
          ],
          edits: [
            {
              filePath: "src/checkout.ts",
              originalSnippet:
                '  if (flagsmith.hasFeature("legacy_checkout")) {\n    return `Legacy Checkout: ${formatted}`;\n  }\n  return `Modern Checkout: ${formatted}`;',
              replacementSnippet: "  return `Legacy Checkout: ${formatted}`;",
              rationale:
                "legacy_checkout is enabled in every environment; collapse the conditional to the enabled branch.",
            },
            {
              filePath: "src/cart.ts",
              originalSnippet:
                '  if (hasFeature("legacy_checkout")) {\n    return `Proceed (${itemCount})`;\n  }\n  return `Continue to Checkout (${itemCount})`;',
              replacementSnippet: "  return `Proceed (${itemCount})`;",
              rationale:
                "legacy_checkout is enabled in every environment; keep the enabled cart button label.",
            },
          ],
        };

        return {
          rawText: JSON.stringify(payload),
          model: "flowpin-demo-ai-v1",
        };
      }

      const fallback: AiProposalPayload = {
        flagName,
        winningBranch: "enabled",
        summary: `Demo proposal for ${flagName}: manual inspection recommended when no matching seed snippets are present.`,
        riskNotes: [
          "Demo AI client only has pre-built edits for the seeded legacy_checkout flag.",
        ],
        edits: [],
      };

      return {
        rawText: JSON.stringify(fallback),
        model: "flowpin-demo-ai-v1",
      };
    },
  };
}
