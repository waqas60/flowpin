import { FlagsmithApiError } from "../../utils/errors.js";
import { getFlagsmithConfig, type FlagsmithConfig } from "../../config/env.js";
import type {
  RawFlagsmithEnvironment,
  RawFlagsmithFeature,
  RawFlagsmithFeatureState,
  RawFlagsmithProject,
} from "../../types/flagsmith.js";

const MAX_PAGINATION_PAGES = 100;

export type FetchLike = (
  input: string,
  init?: RequestInit
) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

interface PaginatedPayload<T> {
  results: T[];
  next?: string | null;
}

function mapHttpError(status: number): FlagsmithApiError {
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

function resolveNextPageUrl(nextUrl: string, baseUrl: string): string {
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

export interface FlagsmithClient {
  resolveConfig(): FlagsmithConfig;
  getProject(): Promise<RawFlagsmithProject>;
  getEnvironments(): Promise<RawFlagsmithEnvironment[]>;
  getFeatures(): Promise<RawFlagsmithFeature[]>;
  getFeature(featureId: string | number): Promise<RawFlagsmithFeature>;
  createFeature(payload: Record<string, unknown>): Promise<RawFlagsmithFeature>;
  updateFeature(
    featureId: string | number,
    payload: Record<string, unknown>
  ): Promise<RawFlagsmithFeature>;
  getEnvironmentFeatureStates(
    environmentApiKey: string
  ): Promise<RawFlagsmithFeatureState[]>;
  updateEnvironmentFeatureState(
    environmentApiKey: string,
    featureStateId: number,
    payload: Record<string, unknown>
  ): Promise<RawFlagsmithFeatureState>;
  updateEnvironmentFeatureV2(
    environmentApiKey: string,
    featureId: number,
    payload: Record<string, unknown>
  ): Promise<{
    environment_default?: {
      enabled?: boolean;
      value?: { type?: string; value?: string | number | boolean | null } | null;
    };
  }>;
}

export function createFlagsmithClient({
  config = null,
  fetchFn = globalThis.fetch as unknown as FetchLike,
}: {
  config?: FlagsmithConfig | null;
  fetchFn?: FetchLike;
} = {}): FlagsmithClient {
  function resolveConfig(): FlagsmithConfig {
    return config ?? getFlagsmithConfig();
  }

  async function requestJson<T>(
    urlOrPath: string,
    { method = "GET", body }: { method?: string; body?: Record<string, unknown> } = {}
  ): Promise<T> {
    const resolvedConfig = resolveConfig();
    const targetUrl = urlOrPath.startsWith("http")
      ? urlOrPath
      : `${resolvedConfig.baseUrl}${urlOrPath}`;

    const headers: Record<string, string> = {
      Authorization: `Api-Key ${resolvedConfig.apiToken}`,
      Accept: "application/json",
    };

    const fetchOptions: RequestInit = {
      method,
      headers,
      signal: AbortSignal.timeout(resolvedConfig.timeoutMs),
    };

    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      fetchOptions.body = JSON.stringify(body);
    }

    let response: Awaited<ReturnType<FetchLike>>;
    try {
      response = await fetchFn(targetUrl, fetchOptions);
    } catch (error) {
      const errName = error instanceof Error ? error.name : "";
      if (errName === "TimeoutError" || errName === "AbortError") {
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

    let data: unknown;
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

    return data as T;
  }

  async function requestPaginatedList<T>(initialPath: string): Promise<T[]> {
    const resolvedConfig = resolveConfig();
    const items: T[] = [];
    let nextUrl: string | null = `${resolvedConfig.baseUrl}${initialPath}`;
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

      const payload: T[] | PaginatedPayload<T> = await requestJson(nextUrl);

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
    resolveConfig,

    async getProject() {
      const { projectId } = resolveConfig();
      const data = await requestJson<RawFlagsmithProject>(
        `/api/v1/projects/${encodeURIComponent(projectId)}/`
      );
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
      return requestPaginatedList<RawFlagsmithEnvironment>(
        `/api/v1/environments/?project=${encodeURIComponent(projectId)}`
      );
    },

    async getFeatures() {
      const { projectId } = resolveConfig();
      return requestPaginatedList<RawFlagsmithFeature>(
        `/api/v1/projects/${encodeURIComponent(projectId)}/features/`
      );
    },

    async getFeature(featureId) {
      const { projectId } = resolveConfig();
      const data = await requestJson<RawFlagsmithFeature>(
        `/api/v1/projects/${encodeURIComponent(projectId)}/features/${encodeURIComponent(String(featureId))}/`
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
      return requestJson<RawFlagsmithFeature>(
        `/api/v1/projects/${encodeURIComponent(projectId)}/features/`,
        { method: "POST", body: payload }
      );
    },

    async updateFeature(featureId, payload) {
      const { projectId } = resolveConfig();
      return requestJson<RawFlagsmithFeature>(
        `/api/v1/projects/${encodeURIComponent(projectId)}/features/${encodeURIComponent(String(featureId))}/`,
        { method: "PATCH", body: payload }
      );
    },

    async getEnvironmentFeatureStates(environmentApiKey) {
      return requestPaginatedList<RawFlagsmithFeatureState>(
        `/api/v1/environments/${encodeURIComponent(environmentApiKey)}/featurestates/`
      );
    },

    async updateEnvironmentFeatureState(environmentApiKey, featureStateId, payload) {
      return requestJson<RawFlagsmithFeatureState>(
        `/api/v1/environments/${encodeURIComponent(environmentApiKey)}/featurestates/${encodeURIComponent(String(featureStateId))}/`,
        { method: "PATCH", body: payload }
      );
    },

    async updateEnvironmentFeatureV2(environmentApiKey, featureId, payload) {
      return requestJson<{
        environment_default?: {
          enabled?: boolean;
          value?: { type?: string; value?: string | number | boolean | null } | null;
        };
      }>(
        `/api/__future__/environments/${encodeURIComponent(environmentApiKey)}/features/${encodeURIComponent(String(featureId))}/`,
        { method: "PATCH", body: payload }
      );
    },
  };
}
