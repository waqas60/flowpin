import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createFlagsmithClient } from "../clients/flagsmith.client.js";
import { createFlagsmithService } from "../services/flagsmith.service.js";
import { getFlagsmithConfig } from "../utils/flagsmith.config.js";
import { ConfigurationError, FlagsmithApiError } from "../utils/errors.js";
import { createApp } from "../index.js";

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

  it("maps 401, 403, 404, 429, and 5xx HTTP responses to FlagsmithApiError", async () => {
    const cases = [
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

import { EventEmitter } from "node:events";

function dispatchRequest(app, { method = "GET", url = "/" } = {}) {
  return new Promise((resolve, reject) => {
    const req = new EventEmitter();
    req.method = method;
    req.url = url;
    req.originalUrl = url;
    req.headers = { host: "localhost" };
    req.socket = {};
    req.connection = req.socket;

    const headers = {};
    const chunks = [];
    const res = new EventEmitter();
    res.statusCode = 200;
    res.headersSent = false;
    res.locals = {};
    res.setHeader = (name, value) => {
      headers[name.toLowerCase()] = value;
    };
    res.getHeader = (name) => headers[name.toLowerCase()];
    res.removeHeader = (name) => {
      delete headers[name.toLowerCase()];
    };
    res.writeHead = (statusCode, statusHeaders) => {
      res.statusCode = statusCode;
      if (statusHeaders) {
        for (const [k, v] of Object.entries(statusHeaders)) {
          res.setHeader(k, v);
        }
      }
      res.headersSent = true;
    };
    res.write = (chunk) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      return true;
    };
    res.end = (chunk) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      res.headersSent = true;
      const rawBody = Buffer.concat(chunks).toString("utf8");
      resolve({
        status: res.statusCode,
        headers,
        body: rawBody ? JSON.parse(rawBody) : null,
      });
    };

    app.handle(req, res, (err) => {
      if (err) reject(err);
    });
  });
}

describe("GET /api/integrations/flagsmith/flags route", () => {
  it("returns 200 with normalized project, environments, features and no secrets", async () => {
    const client = createFlagsmithClient({
      config: TEST_CONFIG,
      fetchFn: async (url) => {
        if (url.endsWith("/projects/42/")) {
          return makeJsonResponse({
            id: 42,
            name: "FlowPin Demo",
            uuid: "proj-uuid-1",
            organisation: 7,
            hide_disabled_flags: false,
          });
        }
        if (url.includes("/environments/")) {
          return makeJsonResponse([
            { id: 101, name: "Development", api_key: "secret-env-key", project: 42 },
          ]);
        }
        return makeJsonResponse({
          count: 1,
          next: null,
          previous: null,
          results: [{ id: 1, name: "dark_mode", type: "STANDARD" }],
        });
      },
    });

    const app = createApp({
      flagsmithService: createFlagsmithService({ client }),
    });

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
