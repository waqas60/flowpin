import type {
  ApiErrorPayload,
  FlagsmithFeature,
  FlagsmithFeatureState,
  FlagsmithOverview,
  GitHubBranch,
  GitHubRepositorySummary,
  HealthStatus,
  ScanDetail,
  ScanImpact,
  ScanSummary,
  WebhookDelivery,
  WorkflowSnapshot,
  WorkflowStatus,
} from "../types/api";

const API_BASE = import.meta.env?.VITE_API_BASE_URL ?? "";

export class ApiClientError extends Error {
  public readonly code: string;
  public readonly status: number;

  constructor(message: string, code: string, status: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

async function requestApi<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    ...init,
  });

  const payload = (await response.json()) as {
    success?: boolean;
    data?: T;
    error?: ApiErrorPayload;
  };

  if (!response.ok || payload.success === false) {
    throw new ApiClientError(
      payload.error?.message ?? `Request failed (${response.status})`,
      payload.error?.code ?? "API_ERROR",
      response.status
    );
  }

  return payload.data as T;
}

export const flowpinApi = {
  async getHealth(): Promise<HealthStatus> {
    const response = await fetch(`${API_BASE}/health`);
    return (await response.json()) as HealthStatus;
  },

  listInstalledRepositories(): Promise<GitHubRepositorySummary[]> {
    return requestApi("/api/integrations/github/installations/repositories");
  },

  getRepositorySummary(params: {
    owner?: string;
    repo?: string;
    branch?: string;
  }): Promise<GitHubRepositorySummary> {
    const query = new URLSearchParams();
    if (params.owner && params.repo) {
      query.set("owner", params.owner);
      query.set("repo", params.repo);
    }
    if (params.branch) query.set("branch", params.branch);
    const qs = query.toString();
    return requestApi(`/api/integrations/github/repository${qs ? `?${qs}` : ""}`);
  },

  listBranches(params: { owner?: string; repo?: string }): Promise<GitHubBranch[]> {
    const query = new URLSearchParams();
    if (params.owner && params.repo) {
      query.set("owner", params.owner);
      query.set("repo", params.repo);
    }
    const qs = query.toString();
    return requestApi(`/api/integrations/github/branches${qs ? `?${qs}` : ""}`);
  },

  listWebhookDeliveries(): Promise<WebhookDelivery[]> {
    return requestApi("/api/webhooks/github/deliveries");
  },

  getFlagsmithOverview(): Promise<FlagsmithOverview> {
    return requestApi("/api/integrations/flagsmith/flags");
  },

  createFeatureFlag(body: {
    name: string;
    description?: string;
    type?: "STANDARD" | "MULTIVARIATE";
    defaultEnabled?: boolean;
  }): Promise<FlagsmithFeature> {
    return requestApi("/api/integrations/flagsmith/flags", {
      method: "POST",
      body: JSON.stringify(body),
    });
  },

  getEnvironmentStates(environmentId: number): Promise<FlagsmithFeatureState[]> {
    return requestApi(`/api/integrations/flagsmith/environments/${environmentId}/flags`);
  },

  toggleEnvironmentState(
    environmentId: number,
    featureId: number,
    enabled: boolean
  ): Promise<FlagsmithFeatureState> {
    return requestApi(
      `/api/integrations/flagsmith/environments/${environmentId}/flags/${featureId}/state`,
      {
        method: "PATCH",
        body: JSON.stringify({ enabled }),
      }
    );
  },

  listSnapshots(filters?: {
    status?: WorkflowStatus | "";
    repo?: string;
  }): Promise<WorkflowSnapshot[]> {
    const query = new URLSearchParams();
    if (filters?.status) query.set("status", filters.status);
    if (filters?.repo) query.set("repo", filters.repo);
    const qs = query.toString();
    return requestApi(`/api/workflow/snapshots${qs ? `?${qs}` : ""}`);
  },

  createSnapshot(body: {
    environmentId: number;
    workflowName: string;
    owner?: string;
    repo?: string;
    branch?: string;
  }): Promise<WorkflowSnapshot> {
    return requestApi("/api/workflow/snapshots", {
      method: "POST",
      body: JSON.stringify(body),
    });
  },

  updateSnapshotStatus(
    snapshotId: string,
    status: WorkflowStatus
  ): Promise<WorkflowSnapshot> {
    return requestApi(`/api/workflow/snapshots/${snapshotId}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status }),
    });
  },

  runScan(body: {
    owner?: string;
    repo?: string;
    branch?: string;
  }): Promise<ScanDetail> {
    return requestApi("/api/scans", {
      method: "POST",
      body: JSON.stringify(body),
    });
  },

  listScans(repo?: string): Promise<ScanSummary[]> {
    const qs = repo ? `?repo=${encodeURIComponent(repo)}` : "";
    return requestApi(`/api/scans${qs}`);
  },

  getScanDetail(scanId: string): Promise<ScanDetail> {
    return requestApi(`/api/scans/${scanId}`);
  },

  getScanImpact(scanId: string): Promise<ScanImpact> {
    return requestApi(`/api/scans/${scanId}/impact`);
  },
};
