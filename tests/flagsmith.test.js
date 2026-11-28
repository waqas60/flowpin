import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createFlagsmithClient } from "../clients/flagsmith.client.js";
import { createFlagsmithService } from "../services/flagsmith.service.js";
import { getFlagsmithConfig } from "../utils/flagsmith.config.js";
import { ConfigurationError, FlagsmithApiError } from "../utils/errors.js";
import { createApp } from "../index.js";
import { dispatchRequest } from "./helpers/dispatch.js";

const TEST_CONFIG = {
  baseUrl: "https://api.flagsmith.com",
  apiToken: "super-secret-org-token-123",
  projectId: "42",
  timeoutMs: 5000,
};

function makeJsonResponse(body, status = 200) {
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
      (err) =>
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
      (err) =>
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
      (err) =>
        err instanceof ConfigurationError &&
        err.code === "INVALID_FLAGSMITH_URL"
    );
  });
});

describe("Flagsmith API client & service", () => {
  it("sends the correct Authorization Api-Key header and retrieves project", async () => {
    const calls = [];
    const client = createFlagsmithClient({
      config: TEST_CONFIG,
      fetchFn: async (url, options) => {
        calls.push({ url, options });
        return makeJsonResponse({
          id: 42,
          name: "FlowPin Demo",
          uuid: "proj-uuid-1",
          organisation: 7,
          hide_disabled_flags: false,
        });
      },
    });

    const service = createFlagsmithService({ client });
    const project = await service.getProject();

    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "https://api.flagsmith.com/api/v1/projects/42/");
    assert.equal(calls[0].options.method, "GET");
    assert.equal(
      calls[0].options.headers.Authorization,
      "Api-Key super-secret-org-token-123"
    );
    assert.deepEqual(project, {
      id: 42,
      name: "FlowPin Demo",
      uuid: "proj-uuid-1",
      organisation: 7,
      hideDisabledFlags: false,
    });
  });

  it("retrieves and normalizes environments without exposing environment api_key", async () => {
    const client = createFlagsmithClient({
      config: TEST_CONFIG,
      fetchFn: async (url) => {
        assert.equal(
          url,
          "https://api.flagsmith.com/api/v1/environments/?project=42"
        );
        return makeJsonResponse({
          count: 2,
          next: null,
          previous: null,
          results: [
            {
              id: 101,
              name: "Development",
              api_key: "env-sdk-secret-dev",
              project: 42,
              description: "Dev env",
            },
            {
              id: 102,
              name: "Production",
              api_key: "env-sdk-secret-prod",
              project: 42,
            },
          ],
        });
      },
    });

    const service = createFlagsmithService({ client });
    const environments = await service.getEnvironments();

    assert.deepEqual(environments, [
      { id: 101, name: "Development", description: "Dev env", project: 42 },
      { id: 102, name: "Production", description: null, project: 42 },
    ]);
    assert.equal(JSON.stringify(environments).includes("env-sdk-secret"), false);
  });

  it("retrieves and normalizes paginated features", async () => {
    const requestedUrls = [];
    const client = createFlagsmithClient({
      config: TEST_CONFIG,
      fetchFn: async (url) => {
        requestedUrls.push(url);
        if (url === "https://api.flagsmith.com/api/v1/projects/42/features/") {
          return makeJsonResponse({
            count: 2,
            next: "https://api.flagsmith.com/api/v1/projects/42/features/?page=2",
            previous: null,
            results: [
              {
                id: 1,
                name: "new_checkout",
                description: "Enable new checkout",
                type: "STANDARD",
                default_enabled: true,
                initial_value: null,
                created_date: "2026-01-01T00:00:00Z",
                project: 42,
                is_archived: false,
                tags: [1],
              },
            ],
          });
        }
        return makeJsonResponse({
          count: 2,
          next: null,
          previous: "https://api.flagsmith.com/api/v1/projects/42/features/",
          results: [
            {
              id: 2,
              name: "banner_text",
              type: "MULTIVARIATE",
            },
          ],
        });
      },
    });

    const service = createFlagsmithService({ client });
    const features = await service.getFeatures();

    assert.deepEqual(requestedUrls, [
      "https://api.flagsmith.com/api/v1/projects/42/features/",
      "https://api.flagsmith.com/api/v1/projects/42/features/?page=2",
    ]);
    assert.equal(features.length, 2);
    assert.deepEqual(features[0], {
      id: 1,
      name: "new_checkout",
      description: "Enable new checkout",
      type: "STANDARD",
      defaultEnabled: true,
      initialValue: null,
      createdDate: "2026-01-01T00:00:00Z",
      project: 42,
      isArchived: false,
      tags: [1],
    });
    assert.deepEqual(features[1], {
      id: 2,
      name: "banner_text",
      description: null,
      type: "MULTIVARIATE",
      defaultEnabled: null,
      initialValue: null,
      createdDate: null,
      project: null,
      isArchived: null,
      tags: [],
    });
  });

  it("retrieves single feature, creates feature, and updates global feature", async () => {
    const calls = [];
    const client = createFlagsmithClient({
      config: TEST_CONFIG,
      fetchFn: async (url, options) => {
        calls.push({ url, method: options.method, body: options.body ? JSON.parse(options.body) : null });
        if (options.method === "POST") {
          return makeJsonResponse({
            id: 9,
            name: "beta_banner",
            description: "Beta banner",
            type: "STANDARD",
            default_enabled: false,
            initial_value: "v1",
            project: 42,
          }, 201);
        }
        if (options.method === "PATCH") {
          return makeJsonResponse({
            id: 9,
            name: "beta_banner",
            description: "Updated description",
            type: "STANDARD",
            default_enabled: true,
            initial_value: "v2",
            project: 42,
          });
        }
        return makeJsonResponse({
          id: 9,
          name: "beta_banner",
          description: "Beta banner",
          type: "STANDARD",
          project: 42,
        });
      },
    });

    const service = createFlagsmithService({ client });

    const created = await service.createFeature({
      name: " beta_banner ",
      description: "Beta banner",
      defaultEnabled: false,
      initialValue: "v1",
    });
    assert.equal(created.id, 9);
    assert.deepEqual(calls[0].body, {
      name: "beta_banner",
      description: "Beta banner",
      type: "STANDARD",
      default_enabled: false,
      initial_value: "v1",
    });

    const fetched = await service.getFeature(9);
    assert.equal(fetched.name, "beta_banner");
    assert.equal(calls[1].url, "https://api.flagsmith.com/api/v1/projects/42/features/9/");

    const updated = await service.updateFeature(9, {
      description: "Updated description",
      defaultEnabled: true,
    });
    assert.equal(updated.description, "Updated description");
    assert.deepEqual(calls[2].body, {
      description: "Updated description",
      default_enabled: true,
    });
  });

  it("retrieves and updates environment-specific feature states without exposing api_key", async () => {
    const calls = [];
    const client = createFlagsmithClient({
      config: TEST_CONFIG,
      fetchFn: async (url, options) => {
        calls.push({ url, method: options.method });
        if (url.includes("/environments/?project=42")) {
          return makeJsonResponse([
            { id: 101, name: "Development", api_key: "env-dev-secret-key", project: 42 },
          ]);
        }
        if (url.endsWith("/featurestates/") && options.method === "GET") {
          return makeJsonResponse({
            count: 2,
            next: null,
            results: [
              { id: 500, feature: 9, environment: 101, enabled: false, feature_state_value: null, feature_segment: null, identity: null },
              { id: 501, feature: 9, environment: 101, enabled: true, feature_state_value: null, feature_segment: 12, identity: null },
            ],
          });
        }
        if (url.endsWith("/featurestates/500/") && options.method === "PATCH") {
          const sent = JSON.parse(options.body);
          return makeJsonResponse({
            id: 500,
            feature: 9,
            environment: 101,
            enabled: sent.enabled,
            feature_state_value: sent.feature_state_value ?? null,
            feature_segment: null,
            identity: null,
          });
        }
        throw new Error(`Unexpected URL: ${url}`);
      },
    });

    const service = createFlagsmithService({ client });
    const states = await service.getEnvironmentFeatureStates(101);
    assert.equal(states.length, 1);
    assert.deepEqual(states[0], {
      id: 500,
      feature: 9,
      environment: 101,
      enabled: false,
      featureStateValue: null,
      featureSegment: null,
      identity: null,
    });

    const updated = await service.setEnvironmentFeatureState(101, 9, {
      enabled: true,
      featureStateValue: "enabled-val",
    });
    assert.equal(updated.enabled, true);
    assert.equal(updated.featureStateValue, "enabled-val");
    assert.equal(JSON.stringify(updated).includes("env-dev-secret-key"), false);
  });

  it("handles empty feature and environment lists cleanly", async () => {
    const client = createFlagsmithClient({
      config: TEST_CONFIG,
      fetchFn: async () =>
        makeJsonResponse({ count: 0, next: null, previous: null, results: [] }),
    });

    const service = createFlagsmithService({ client });
    assert.deepEqual(await service.getEnvironments(), []);
    assert.deepEqual(await service.getFeatures(), []);
  });

  it("maps 400, 401, 403, 404, 429, and 5xx HTTP responses to FlagsmithApiError", async () => {
    const cases = [
      { status: 400, expectedStatus: 400, expectedCode: "FLAGSMITH_BAD_REQUEST" },
      { status: 401, expectedStatus: 401, expectedCode: "FLAGSMITH_UNAUTHORIZED" },
      { status: 403, expectedStatus: 403, expectedCode: "FLAGSMITH_FORBIDDEN" },
      { status: 404, expectedStatus: 404, expectedCode: "FLAGSMITH_NOT_FOUND" },
      { status: 429, expectedStatus: 429, expectedCode: "FLAGSMITH_RATE_LIMITED" },
      { status: 503, expectedStatus: 502, expectedCode: "FLAGSMITH_UPSTREAM_ERROR" },
    ];

    for (const testCase of cases) {
      const client = createFlagsmithClient({
        config: TEST_CONFIG,
        fetchFn: async () => makeJsonResponse({ detail: "error" }, testCase.status),
      });

      await assert.rejects(
        () => client.getProject(),
        (err) =>
          err instanceof FlagsmithApiError &&
          err.statusCode === testCase.expectedStatus &&
          err.code === testCase.expectedCode &&
          !err.message.includes(TEST_CONFIG.apiToken)
      );
    }
  });

  it("handles network failures and timeouts without leaking secrets", async () => {
    const networkClient = createFlagsmithClient({
      config: TEST_CONFIG,
      fetchFn: async () => {
        throw new Error(`connect ECONNREFUSED (${TEST_CONFIG.apiToken})`);
      },
    });

    await assert.rejects(
      () => networkClient.getProject(),
      (err) =>
        err instanceof FlagsmithApiError &&
        err.statusCode === 502 &&
        err.code === "FLAGSMITH_NETWORK_ERROR" &&
        !err.message.includes(TEST_CONFIG.apiToken)
    );

    const timeoutClient = createFlagsmithClient({
      config: TEST_CONFIG,
      fetchFn: async () => {
        const err = new Error("aborted");
        err.name = "TimeoutError";
        throw err;
      },
    });

    await assert.rejects(
      () => timeoutClient.getProject(),
      (err) =>
        err instanceof FlagsmithApiError &&
        err.statusCode === 504 &&
        err.code === "FLAGSMITH_TIMEOUT"
    );
  });
});

describe("Flagsmith routes, validation, and centralized error handling", () => {
  function createMockApp() {
    const client = createFlagsmithClient({
      config: TEST_CONFIG,
      fetchFn: async (url, options) => {
        if (url.endsWith("/projects/42/")) {
          return makeJsonResponse({
            id: 42,
            name: "FlowPin Demo",
            uuid: "proj-uuid-1",
            organisation: 7,
            hide_disabled_flags: false,
          });
        }
        if (url.includes("/environments/?project=42")) {
          return makeJsonResponse([
            { id: 101, name: "Development", api_key: "secret-env-key", project: 42 },
          ]);
        }
        if (url.endsWith("/projects/42/features/") && options.method === "POST") {
          const body = JSON.parse(options.body);
          return makeJsonResponse({ id: 55, ...body, project: 42 }, 201);
        }
        if (url.endsWith("/projects/42/features/1/") && options.method === "GET") {
          return makeJsonResponse({ id: 1, name: "dark_mode", type: "STANDARD" });
        }
        if (url.endsWith("/featurestates/") && options.method === "GET") {
          return makeJsonResponse([
            { id: 700, feature: 1, environment: 101, enabled: false, feature_state_value: null },
          ]);
        }
        if (url.endsWith("/featurestates/700/") && options.method === "PATCH") {
          const body = JSON.parse(options.body);
          return makeJsonResponse({
            id: 700,
            feature: 1,
            environment: 101,
            enabled: body.enabled,
            feature_state_value: body.feature_state_value ?? null,
          });
        }
        return makeJsonResponse({
          count: 1,
          next: null,
          previous: null,
          results: [{ id: 1, name: "dark_mode", type: "STANDARD" }],
        });
      },
    });

    return createApp({
      flagsmithService: createFlagsmithService({ client }),
    });
  }

  it("returns 200 with normalized project, environments, features and no secrets", async () => {
    const app = createMockApp();
    const response = await dispatchRequest(app, {
      method: "GET",
      url: "/api/integrations/flagsmith/flags",
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
    assert.equal(response.body.data.project.id, 42);
    assert.equal(response.body.data.environments.length, 1);
    assert.equal(response.body.data.features.length, 1);

    const serialized = JSON.stringify(response.body);
    assert.equal(serialized.includes(TEST_CONFIG.apiToken), false);
    assert.equal(serialized.includes("secret-env-key"), false);
  });

  it("creates a feature flag and toggles an environment flag state via API routes", async () => {
    const app = createMockApp();

    const created = await dispatchRequest(app, {
      method: "POST",
      url: "/api/integrations/flagsmith/flags",
      body: { name: "checkout_v2", description: "New flow", defaultEnabled: true },
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.success, true);
    assert.equal(created.body.data.name, "checkout_v2");

    const toggled = await dispatchRequest(app, {
      method: "PATCH",
      url: "/api/integrations/flagsmith/environments/101/flags/1/state",
      body: { enabled: true },
    });
    assert.equal(toggled.status, 200);
    assert.equal(toggled.body.success, true);
    assert.equal(toggled.body.data.enabled, true);
    assert.equal(JSON.stringify(toggled.body).includes("secret-env-key"), false);
  });

  it("validates route parameters, request bodies, malformed JSON, and unknown routes", async () => {
    const app = createMockApp();

    const badParam = await dispatchRequest(app, {
      method: "GET",
      url: "/api/integrations/flagsmith/flags/abc",
    });
    assert.equal(badParam.status, 400);
    assert.equal(badParam.body.error.code, "INVALID_PARAMETER");

    const badBody = await dispatchRequest(app, {
      method: "POST",
      url: "/api/integrations/flagsmith/flags",
      body: { name: "", type: "INVALID" },
    });
    assert.equal(badBody.status, 400);
    assert.equal(badBody.body.error.code, "VALIDATION_ERROR");

    const badState = await dispatchRequest(app, {
      method: "PATCH",
      url: "/api/integrations/flagsmith/environments/101/flags/1/state",
      body: { enabled: "yes" },
    });
    assert.equal(badState.status, 400);
    assert.equal(badState.body.error.code, "VALIDATION_ERROR");

    const badJson = await dispatchRequest(app, {
      method: "POST",
      url: "/api/integrations/flagsmith/flags",
      body: "{bad-json",
    });
    assert.equal(badJson.status, 400);
    assert.equal(badJson.body.error.code, "INVALID_JSON");

    const unknownRoute = await dispatchRequest(app, {
      method: "GET",
      url: "/api/does-not-exist",
    });
    assert.equal(unknownRoute.status, 404);
    assert.equal(unknownRoute.body.error.code, "ROUTE_NOT_FOUND");
  });

  it("returns structured error JSON without secrets when Flagsmith returns 401", async () => {
    const client = createFlagsmithClient({
      config: TEST_CONFIG,
      fetchFn: async () => makeJsonResponse({ detail: "Invalid token" }, 401),
    });

    const app = createApp({
      flagsmithService: createFlagsmithService({ client }),
    });

    const response = await dispatchRequest(app, {
      method: "GET",
      url: "/api/integrations/flagsmith/flags",
    });

    assert.equal(response.status, 401);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, "FLAGSMITH_UNAUTHORIZED");
    assert.equal(JSON.stringify(response.body).includes(TEST_CONFIG.apiToken), false);
  });
});
