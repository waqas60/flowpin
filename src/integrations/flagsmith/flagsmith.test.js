import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { getProject, listEnvironments, listFeatures } from "./flagsmith.service.js";

const FAKE_TOKEN = "fake-test-token-123";
const originalFetch = globalThis.fetch;
const originalEnv = { ...process.env };

function mockFetch(...responses) {
  let i = 0;
  globalThis.fetch = async () => {
    const r = responses[Math.min(i++, responses.length - 1)];
    return {
      ok: r.status >= 200 && r.status < 300,
      status: r.status,
      json: async () => r.body,
    };
  };
}

beforeEach(() => {
  process.env.FLAGSMITH_API_URL = "https://flagsmith.test";
  process.env.FLAGSMITH_API_TOKEN = FAKE_TOKEN;
  process.env.FLAGSMITH_PROJECT_ID = "123";
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  process.env = { ...originalEnv };
});

test("missing token gives config error", async () => {
  delete process.env.FLAGSMITH_API_TOKEN;
  await assert.rejects(getProject(), /FLAGSMITH_API_TOKEN/);
});

test("missing project ID gives config error", async () => {
  delete process.env.FLAGSMITH_PROJECT_ID;
  await assert.rejects(getProject(), /FLAGSMITH_PROJECT_ID/);
});

test("getProject returns normalized project", async () => {
  mockFetch({ status: 200, body: { id: 123, name: "Demo", extra: "x" } });
  assert.deepEqual(await getProject(), { id: 123, name: "Demo" });
});

test("listEnvironments returns environments (array response)", async () => {
  mockFetch({ status: 200, body: [{ id: 10, name: "Development", api_key: "secret" }] });
  assert.deepEqual(await listEnvironments(), [{ id: 10, name: "Development" }]);
});

test("listFeatures returns features", async () => {
  mockFetch({
    status: 200,
    body: { results: [{ id: 1, name: "new_checkout", description: null }], next: null },
  });
  assert.deepEqual(await listFeatures(), [
    { id: 1, name: "new_checkout", description: null, archived: false },
  ]);
});

test("listFeatures follows pagination", async () => {
  mockFetch(
    { status: 200, body: { results: [{ id: 1, name: "a" }], next: "https://flagsmith.test/api/v1/projects/123/features/?page=2" } },
    { status: 200, body: { results: [{ id: 2, name: "b" }], next: null } }
  );
  const features = await listFeatures();
  assert.equal(features.length, 2);
});

test("empty feature list returns empty array", async () => {
  mockFetch({ status: 200, body: { results: [], next: null } });
  assert.deepEqual(await listFeatures(), []);
});

test("401 is handled clearly", async () => {
  mockFetch({ status: 401, body: {} });
  await assert.rejects(getProject(), /authentication failed/);
});

test("403 is handled clearly", async () => {
  mockFetch({ status: 403, body: {} });
  await assert.rejects(getProject(), /access forbidden/);
});

test("429 is handled clearly", async () => {
  mockFetch({ status: 429, body: {} });
  await assert.rejects(getProject(), /rate limit/);
});

test("500 is handled clearly", async () => {
  mockFetch({ status: 500, body: {} });
  await assert.rejects(getProject(), /request failed \(500\)/);
});

test("token never appears in error messages", async () => {
  mockFetch({ status: 401, body: {} });
  try {
    await getProject();
    assert.fail("should have thrown");
  } catch (err) {
    assert.ok(!err.message.includes(FAKE_TOKEN));
  }
});