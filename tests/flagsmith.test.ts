import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createFlagsmithClient, type FetchLike } from "../src/integrations/flagsmith/flagsmith.client.js";
import { createFlagsmithService } from "../src/services/flagsmith.service.js";
import { getFlagsmithConfig, type FlagsmithConfig } from "../src/config/env.js";
import { ConfigurationError, FlagsmithApiError } from "../src/utils/errors.js";
import { createApp } from "../src/app.js";
import {
  createTestAuthService,
  dispatchRequest,
  TEST_AUTH_HEADERS,
} from "./helpers/dispatch.js";

const TEST_CONFIG: FlagsmithConfig = {
  baseUrl: "https://api.flagsmith.com",
  apiToken: "super-secret-org-token-123",
  projectId: "42",
  timeoutMs: 5000,
};

function makeJsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return body;
    },
  };
}

describe("Flagsmith config validation", () => {
  it("throws ConfigurationError when FLAGSMITH_API_TOKEN is missing", () => {
    assert.throws(
      () =>
        getFlagsmithConfig({
          FLAGSMITH_API_URL: "https://api.flagsmith.com",
          FLAGSMITH_PROJECT_ID: "42",
        }),
      (err: unknown) =>
        err instanceof ConfigurationError &&
        err.code === "MISSING_FLAGSMITH_TOKEN"
    );
  });

  it("throws ConfigurationError when FLAGSMITH_PROJECT_ID is missing", () => {
    assert.throws(
      () =>
        getFlagsmithConfig({
          FLAGSMITH_API_URL: "https://api.flagsmith.com",
          FLAGSMITH_API_TOKEN: "secret-token",
        }),
      (err: unknown) =>
        err instanceof ConfigurationError &&
        err.code === "MISSING_FLAGSMITH_PROJECT_ID"
    );
  });

  it("throws ConfigurationError when FLAGSMITH_API_URL is invalid", () => {
    assert.throws(
      () =>
        getFlagsmithConfig({
          FLAGSMITH_API_URL: "not-a-valid-url",
          FLAGSMITH_API_TOKEN: "secret-token",
          FLAGSMITH_PROJECT_ID: "42",
        }),
      (err: unknown) =>
        err instanceof ConfigurationError &&
        err.code === "INVALID_FLAGSMITH_URL"
    );
  });
});

describe("Flagsmith API client & service", () => {
  it("sends Authorization Api-Key header and retrieves project", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetchFn: FetchLike = async (url, init) => {
      calls.push({ url, init });
      return makeJsonResponse({
        id: 42,
        name: "FlowPin Demo",
        uuid: "proj-uuid-1",
        organisation: 7,
        hide_disabled_flags: false,
      });
    };

    const client = createFlagsmithClient({ config: TEST_CONFIG, fetchFn });
    const service = createFlagsmithService({ client });
    const project = await service.getProject();

    assert.equal(calls.length, 1);
    assert.equal(calls[0]?.url, "https://api.flagsmith.com/api/v1/projects/42/");
    const headers = calls[0]?.init?.headers as Record<string, string>;
    assert.equal(headers.Authorization, "Api-Key super-secret-org-token-123");
    assert.deepEqual(project, {
      id: 42,
      name: "FlowPin Demo",
      uuid: "proj-uuid-1",
      organisation: 7,
      hideDisabledFlags: false,
    });
  });

  it("retrieves environments without exposing environment api_key", async () => {
    const client = createFlagsmithClient({
      config: TEST_CONFIG,
      fetchFn: async () =>
        makeJsonResponse({
          count: 2,
          next: null,
          results: [
            { id: 101, name: "Development", api_key: "env-sdk-secret-dev", project: 42, description: "Dev" },
            { id: 102, name: "Production", api_key: "env-sdk-secret-prod", project: 42 },
          ],
        }),
    });

    const service = createFlagsmithService({ client });
    const environments = await service.getEnvironments();

    assert.deepEqual(environments, [
      { id: 101, name: "Development", description: "Dev", project: 42 },
      { id: 102, name: "Production", description: null, project: 42 },
    ]);
    assert.equal(JSON.stringify(environments).includes("env-sdk-secret"), false);
  });

  it("retrieves paginated features, creates feature, updates feature, and toggles env state", async () => {
    const client = createFlagsmithClient({
      config: TEST_CONFIG,
      fetchFn: async (url, init) => {
        if (url === "https://api.flagsmith.com/api/v1/projects/42/features/" && init?.method === "GET") {
          return makeJsonResponse({
            count: 2,
            next: "https://api.flagsmith.com/api/v1/projects/42/features/?page=2",
            results: [{ id: 1, name: "new_checkout", type: "STANDARD", default_enabled: true }],
          });
        }
        if (url === "https://api.flagsmith.com/api/v1/projects/42/features/?page=2") {
          return makeJsonResponse({
            count: 2,
            next: null,
            results: [{ id: 2, name: "banner_text", type: "MULTIVARIATE" }],
          });
        }
        if (url.endsWith("/features/") && init?.method === "POST") {
          return makeJsonResponse({ id: 9, name: "beta_banner", type: "STANDARD", project: 42 }, 201);
        }
        if (url.endsWith("/features/9/") && init?.method === "PATCH") {
          return makeJsonResponse({ id: 9, name: "beta_banner", description: "Updated", type: "STANDARD", project: 42 });
        }
        if (url.includes("/environments/?project=42")) {
          return makeJsonResponse([{ id: 101, name: "Development", api_key: "env-secret", project: 42 }]);
        }
        if (url.endsWith("/featurestates/") && init?.method === "GET") {
          return makeJsonResponse([{ id: 500, feature: 9, environment: 101, enabled: false, feature_state_value: null }]);
        }
        return makeJsonResponse({ id: 500, feature: 9, environment: 101, enabled: true, feature_state_value: "v2" });
      },
    });

    const service = createFlagsmithService({ client });
    const features = await service.getFeatures();
    assert.equal(features.length, 2);

    const created = await service.createFeature({ name: "beta_banner" });
    assert.equal(created.id, 9);

    const updated = await service.updateFeature(9, { description: "Updated" });
    assert.equal(updated.description, "Updated");

    const state = await service.setEnvironmentFeatureState(101, 9, {
      enabled: true,
      featureStateValue: "v2",
    });
    assert.equal(state.enabled, true);
    assert.equal(state.featureStateValue, "v2");
  });

  it("maps HTTP errors and network failures without leaking secrets", async () => {
    const statuses = [
      { status: 400, expectedStatus: 400, expectedCode: "FLAGSMITH_BAD_REQUEST" },
      { status: 401, expectedStatus: 401, expectedCode: "FLAGSMITH_UNAUTHORIZED" },
      { status: 403, expectedStatus: 403, expectedCode: "FLAGSMITH_FORBIDDEN" },
      { status: 404, expectedStatus: 404, expectedCode: "FLAGSMITH_NOT_FOUND" },
      { status: 429, expectedStatus: 429, expectedCode: "FLAGSMITH_RATE_LIMITED" },
      { status: 503, expectedStatus: 502, expectedCode: "FLAGSMITH_UPSTREAM_ERROR" },
    ];

    for (const tc of statuses) {
      const client = createFlagsmithClient({
        config: TEST_CONFIG,
        fetchFn: async () => makeJsonResponse({ detail: "err" }, tc.status),
      });
      await assert.rejects(
        () => client.getProject(),
        (err: unknown) =>
          err instanceof FlagsmithApiError &&
          err.statusCode === tc.expectedStatus &&
          err.code === tc.expectedCode &&
          !err.message.includes(TEST_CONFIG.apiToken)
      );
    }

    const timeoutClient = createFlagsmithClient({
      config: TEST_CONFIG,
      fetchFn: async () => {
        const err = new Error("timeout");
        err.name = "TimeoutError";
        throw err;
      },
    });
    await assert.rejects(
      () => timeoutClient.getProject(),
      (err: unknown) => err instanceof FlagsmithApiError && err.code === "FLAGSMITH_TIMEOUT"
    );
  });
});

describe("Flagsmith routes, Zod validation, and error middleware", () => {
  it("handles Flagsmith routes and validates invalid inputs cleanly", async () => {
    const client = createFlagsmithClient({
      config: TEST_CONFIG,
      fetchFn: async (url, init) => {
        if (url.endsWith("/projects/42/")) {
          return makeJsonResponse({ id: 42, name: "FlowPin", uuid: "u1", organisation: 1 });
        }
        if (url.includes("/environments/?project=42")) {
          return makeJsonResponse([{ id: 101, name: "Dev", api_key: "env-secret", project: 42 }]);
        }
        if (url.endsWith("/features/") && init?.method === "POST") {
          return makeJsonResponse({ id: 55, name: "checkout_v2", type: "STANDARD" }, 201);
        }
        return makeJsonResponse({ results: [{ id: 1, name: "dark_mode", type: "STANDARD" }], next: null });
      },
    });

    const app = createApp({
      authService: createTestAuthService(),
      flagsmithService: createFlagsmithService({ client }),
      checkDbHealth: async () => ({ connected: true, provider: "postgresql", state: "connected" }),
    });

    const overviewRes = await dispatchRequest<{ success: boolean; data: { project: { id: number } } }>(app, {
      method: "GET",
      url: "/api/integrations/flagsmith/flags",
      headers: TEST_AUTH_HEADERS,
    });
    assert.equal(overviewRes.status, 200);
    assert.equal(overviewRes.body.data.project.id, 42);

    const createRes = await dispatchRequest<{ success: boolean; data: { name: string } }>(app, {
      method: "POST",
      url: "/api/integrations/flagsmith/flags",
      body: { name: "checkout_v2" },
      headers: TEST_AUTH_HEADERS,
    });
    assert.equal(createRes.status, 201);
    assert.equal(createRes.body.data.name, "checkout_v2");

    const badParam = await dispatchRequest<{ error: { code: string } }>(app, {
      method: "GET",
      url: "/api/integrations/flagsmith/flags/abc",
      headers: TEST_AUTH_HEADERS,
    });
    assert.equal(badParam.status, 400);
    assert.equal(badParam.body.error.code, "INVALID_PARAMETER");

    const badBody = await dispatchRequest<{ error: { code: string } }>(app, {
      method: "POST",
      url: "/api/integrations/flagsmith/flags",
      body: { name: "", type: "BAD" },
      headers: TEST_AUTH_HEADERS,
    });
    assert.equal(badBody.status, 400);
    assert.equal(badBody.body.error.code, "VALIDATION_ERROR");

    const badJson = await dispatchRequest<{ error: { code: string } }>(app, {
      method: "POST",
      url: "/api/integrations/flagsmith/flags",
      body: "{bad-json",
      headers: TEST_AUTH_HEADERS,
    });
    assert.equal(badJson.status, 400);
    assert.equal(badJson.body.error.code, "INVALID_JSON");
  });
});
