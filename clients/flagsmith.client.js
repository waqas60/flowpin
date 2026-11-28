import { FlagsmithApiError } from "../utils/errors.js";
import { getFlagsmithConfig } from "../utils/flagsmith.config.js";

const MAX_PAGINATION_PAGES = 100;

/**
 * Maps Flagsmith HTTP error statuses to safe, descriptive application errors.
 */
function mapHttpError(status) {
  if (status === 400 || status === 422) {
    return new FlagsmithApiError(
      "Flagsmith rejected the request due to invalid parameters or payload",
      400,
      "FLAGSMITH_BAD_REQUEST"
    );
  }
  if (status === 401) {
    return new FlagsmithApiError(
      "Flagsmith authentication failed: invalid or expired API token",
      401,
      "FLAGSMITH_UNAUTHORIZED"
    );
  }
  if (status === 403) {
    return new FlagsmithApiError(
      "Flagsmith access denied: insufficient permissions for this resource",
      403,
      "FLAGSMITH_FORBIDDEN"
    );
  }
  if (status === 404) {
    return new FlagsmithApiError(
      "Flagsmith resource not found (check FLAGSMITH_PROJECT_ID or resource ID)",
      404,
      "FLAGSMITH_NOT_FOUND"
    );
  }
  if (status === 429) {
    return new FlagsmithApiError(
      "Flagsmith API rate limit exceeded; please retry later",
      429,
      "FLAGSMITH_RATE_LIMITED"
    );
  }
  if (status >= 500) {
    return new FlagsmithApiError(
      `Flagsmith service error (HTTP ${status})`,
      502,
      "FLAGSMITH_UPSTREAM_ERROR"
    );
  }
  return new FlagsmithApiError(
    `Flagsmith API request failed (HTTP ${status})`,
    502,
    "FLAGSMITH_HTTP_ERROR"
  );
}

/**
 * Resolves a pagination `next` URL safely against the configured base URL.
 * Rejects cross-origin redirects so the Management API token is never leaked.
 */
function resolveNextPageUrl(nextUrl, baseUrl) {
  const baseOrigin = new URL(baseUrl).origin;
  const resolved = new URL(nextUrl, baseUrl);
  if (resolved.origin !== baseOrigin) {
    throw new FlagsmithApiError(
      "Unexpected cross-origin pagination URL from Flagsmith API",
      502,
      "FLAGSMITH_INVALID_RESPONSE"
    );
  }
  return resolved.toString();
}

/**
 * Creates a Flagsmith Management API client.
 */
export function createFlagsmithClient({
  config = null,
  fetchFn = globalThis.fetch,
} = {}) {
  function resolveConfig() {
    return config ?? getFlagsmithConfig();
  }

  async function requestJson(urlOrPath, { method = "GET", body = undefined } = {}) {
    const resolvedConfig = resolveConfig();
    const targetUrl = urlOrPath.startsWith("http")
      ? urlOrPath
      : `${resolvedConfig.baseUrl}${urlOrPath}`;

    const headers = {
      Authorization: `Api-Key ${resolvedConfig.apiToken}`,
      Accept: "application/json",
    };

    const fetchOptions = {
      method,
      headers,
      signal: AbortSignal.timeout(resolvedConfig.timeoutMs),
    };

    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      fetchOptions.body = JSON.stringify(body);
    }

    let response;
    try {
      response = await fetchFn(targetUrl, fetchOptions);
    } catch (error) {
      if (error?.name === "TimeoutError" || error?.name === "AbortError") {
        throw new FlagsmithApiError(
          "Flagsmith API request timed out",
          504,
          "FLAGSMITH_TIMEOUT"
        );
      }
      throw new FlagsmithApiError(
        "Failed to connect to Flagsmith API",
        502,
        "FLAGSMITH_NETWORK_ERROR"
      );
    }

    if (!response.ok) {
      throw mapHttpError(response.status);
    }

    let data;
    try {
      data = await response.json();
    } catch {
      throw new FlagsmithApiError(
        "Flagsmith API returned an invalid JSON response",
        502,
        "FLAGSMITH_INVALID_RESPONSE"
      );
    }

    if (data === null || typeof data !== "object") {
      throw new FlagsmithApiError(
        "Flagsmith API returned an unexpected response format",
        502,
        "FLAGSMITH_INVALID_RESPONSE"
      );
    }

    return data;
  }

  async function requestPaginatedList(initialPath) {
    const resolvedConfig = resolveConfig();
    const items = [];
    let nextUrl = `${resolvedConfig.baseUrl}${initialPath}`;
    let pageCount = 0;

    while (nextUrl) {
      pageCount += 1;
      if (pageCount > MAX_PAGINATION_PAGES) {
        throw new FlagsmithApiError(
          "Flagsmith API pagination exceeded maximum page limit",
          502,
          "FLAGSMITH_PAGINATION_LIMIT"
        );
      }

      const payload = await requestJson(nextUrl);

      if (Array.isArray(payload)) {
        items.push(...payload);
        break;
      }

      if (Array.isArray(payload.results)) {
        items.push(...payload.results);
        nextUrl = payload.next
          ? resolveNextPageUrl(payload.next, resolvedConfig.baseUrl)
          : null;
        continue;
      }

      throw new FlagsmithApiError(
        "Flagsmith API returned an unexpected list response format",
        502,
        "FLAGSMITH_INVALID_RESPONSE"
      );
    }

    return items;
  }

  return {
    async getProject() {
      const { projectId } = resolveConfig();
      const encodedId = encodeURIComponent(projectId);
      const data = await requestJson(`/api/v1/projects/${encodedId}/`);
      if (Array.isArray(data)) {
        throw new FlagsmithApiError(
          "Flagsmith API returned an unexpected project response format",
          502,
          "FLAGSMITH_INVALID_RESPONSE"
        );
      }
      return data;
    },

    async getEnvironments() {
      const { projectId } = resolveConfig();
      const encodedId = encodeURIComponent(projectId);
      return requestPaginatedList(`/api/v1/environments/?project=${encodedId}`);
    },

    async getFeatures() {
      const { projectId } = resolveConfig();
      const encodedId = encodeURIComponent(projectId);
      return requestPaginatedList(`/api/v1/projects/${encodedId}/features/`);
    },

    async getFeature(featureId) {
      const { projectId } = resolveConfig();
      const encodedProjectId = encodeURIComponent(projectId);
      const encodedFeatureId = encodeURIComponent(featureId);
      const data = await requestJson(
        `/api/v1/projects/${encodedProjectId}/features/${encodedFeatureId}/`
      );
      if (Array.isArray(data)) {
        throw new FlagsmithApiError(
          "Flagsmith API returned an unexpected feature response format",
          502,
          "FLAGSMITH_INVALID_RESPONSE"
        );
      }
      return data;
    },

    async createFeature(payload) {
      const { projectId } = resolveConfig();
      const encodedProjectId = encodeURIComponent(projectId);
      return requestJson(`/api/v1/projects/${encodedProjectId}/features/`, {
        method: "POST",
        body: payload,
      });
    },

    async updateFeature(featureId, payload) {
      const { projectId } = resolveConfig();
      const encodedProjectId = encodeURIComponent(projectId);
      const encodedFeatureId = encodeURIComponent(featureId);
      return requestJson(
        `/api/v1/projects/${encodedProjectId}/features/${encodedFeatureId}/`,
        {
          method: "PATCH",
          body: payload,
        }
      );
    },

    async getEnvironmentFeatureStates(environmentApiKey) {
      const encodedKey = encodeURIComponent(environmentApiKey);
      return requestPaginatedList(
        `/api/v1/environments/${encodedKey}/featurestates/`
      );
    },

    async updateEnvironmentFeatureState(environmentApiKey, featureStateId, payload) {
      const encodedKey = encodeURIComponent(environmentApiKey);
      const encodedStateId = encodeURIComponent(featureStateId);
      return requestJson(
        `/api/v1/environments/${encodedKey}/featurestates/${encodedStateId}/`,
        {
          method: "PATCH",
          body: payload,
        }
      );
    },
  };
}
