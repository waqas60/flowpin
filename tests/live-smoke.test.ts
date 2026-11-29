import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createGroqAiClient } from "../src/integrations/ai/groqAiClient.js";
import { createFlagsmithClient } from "../src/integrations/flagsmith/flagsmith.client.js";
import { createGitHubClient } from "../src/integrations/github/github.client.js";

const hasGroq = Boolean(process.env.GROQ_API_KEY?.trim());
const hasFlagsmith = Boolean(
  process.env.FLAGSMITH_API_TOKEN?.trim() && process.env.FLAGSMITH_PROJECT_ID?.trim()
);
const hasGitHub = Boolean(
  process.env.GITHUB_APP_ID?.trim() &&
    process.env.GITHUB_INSTALLATION_ID?.trim() &&
    process.env.GITHUB_PRIVATE_KEY_PATH?.trim()
);

describe("Optional Live Integration Smoke Tests", () => {
  it("Flagsmith live project read", { skip: !hasFlagsmith && "FLAGSMITH_API_TOKEN/FLAGSMITH_PROJECT_ID not set" }, async () => {
    const client = createFlagsmithClient();
    const project = await client.getProject();
    assert.ok(project.id > 0);
  });

  it("GitHub App live installation repositories read", { skip: !hasGitHub && "GITHUB_APP_ID/GITHUB_INSTALLATION_ID/GITHUB_PRIVATE_KEY_PATH not set" }, async () => {
    const client = createGitHubClient();
    const repos = await client.listInstalledRepositories();
    assert.ok(Array.isArray(repos));
  });

  it("Groq live AI JSON completion smoke", { skip: !hasGroq && "GROQ_API_KEY not set" }, async () => {
    const ai = createGroqAiClient();
    const res = await ai.proposeFlagRemoval({
      systemPrompt: 'Return ONLY a valid JSON object: {"ok": true}',
      userPrompt: "Return ok true",
    });
    const parsed = JSON.parse(res.rawText) as { ok?: boolean };
    assert.equal(parsed.ok, true);
  });
});
