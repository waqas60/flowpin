import {
  createFlagsmithClient,
  type FlagsmithClient,
} from "../integrations/flagsmith/flagsmith.client.js";
import {
  normalizeEnvironment,
  normalizeFeature,
  normalizeFeatureState,
  normalizeProject,
} from "../integrations/flagsmith/flagsmith.normalizer.js";
import { FlagsmithApiError, NotFoundError, UnauthorizedError } from "../utils/errors.js";
import type { ConnectionsRepository } from "../repositories/connections.repository.js";
import type { FlagsmithRepository } from "../repositories/flagsmith.repository.js";
import type {
  CreateFeatureInput,
  FlagsmithEnvironmentDto,
  FlagsmithFeatureDto,
  FlagsmithFeatureStateDto,
  FlagsmithOverviewDto,
  FlagsmithProjectDto,
  UpdateFeatureInput,
  UpdateFeatureStateInput,
} from "../types/flagsmith.js";

function toFlagsmithV2Value(
  value: string | number | boolean | null | undefined
): { type: "string" | "int" | "bool"; value: string | number | boolean } {
  if (typeof value === "boolean") {
    return { type: "bool", value };
  }
  if (typeof value === "number" && Number.isInteger(value)) {
    return { type: "int", value };
  }
  return { type: "string", value: value === null || value === undefined ? "" : String(value) };
}

export interface FlagsmithService {
  getProject(): Promise<FlagsmithProjectDto>;
  getEnvironments(): Promise<FlagsmithEnvironmentDto[]>;
  getFeatures(): Promise<FlagsmithFeatureDto[]>;
  getFeature(featureId: string | number): Promise<FlagsmithFeatureDto>;
  createFeature(input: CreateFeatureInput): Promise<FlagsmithFeatureDto>;
  updateFeature(
    featureId: string | number,
    updates: UpdateFeatureInput
  ): Promise<FlagsmithFeatureDto>;
  getEnvironmentFeatureStates(
    environmentId: number
  ): Promise<FlagsmithFeatureStateDto[]>;
  setEnvironmentFeatureState(
    environmentId: number,
    featureId: number,
    input: UpdateFeatureStateInput
  ): Promise<FlagsmithFeatureStateDto>;
  getFlagsmithOverview(): Promise<FlagsmithOverviewDto>;
  forUser?(userId: string): Promise<FlagsmithService>;
}

export function createFlagsmithService({
  client = createFlagsmithClient(),
  flagsmithRepository = null,
  connectionsRepository = null,
}: {
  client?: FlagsmithClient;
  flagsmithRepository?: FlagsmithRepository | null;
  connectionsRepository?: ConnectionsRepository | null;
} = {}): FlagsmithService {
  async function resolveEnvironmentApiKey(environmentId: number): Promise<string> {
    const rawEnvironments = await client.getEnvironments();
    const target = rawEnvironments.find((env) => env.id === environmentId);

    if (!target || !target.api_key) {
      throw new NotFoundError(
        `Flagsmith environment ${environmentId} was not found`,
        "ENVIRONMENT_NOT_FOUND"
      );
    }

    return target.api_key;
  }

  async function getProject(): Promise<FlagsmithProjectDto> {
    const rawProject = await client.getProject();
    return normalizeProject(rawProject);
  }

  async function getEnvironments(): Promise<FlagsmithEnvironmentDto[]> {
    const rawEnvironments = await client.getEnvironments();
    const normalized = rawEnvironments.map(normalizeEnvironment);
    if (flagsmithRepository) {
      const projectId = Number(client.resolveConfig().projectId);
      if (Number.isInteger(projectId) && projectId > 0) {
        await flagsmithRepository.syncEnvironments(projectId, normalized);
      }
    }
    return normalized;
  }

  async function getFeatures(): Promise<FlagsmithFeatureDto[]> {
    const rawFeatures = await client.getFeatures();
    const normalized = rawFeatures.map(normalizeFeature);
    if (flagsmithRepository) {
      const projectId = Number(client.resolveConfig().projectId);
      if (Number.isInteger(projectId) && projectId > 0) {
        await flagsmithRepository.syncFeatures(projectId, normalized);
      }
    }
    return normalized;
  }

  async function getFeature(featureId: string | number): Promise<FlagsmithFeatureDto> {
    const rawFeature = await client.getFeature(featureId);
    const normalized = normalizeFeature(rawFeature);
    if (flagsmithRepository) {
      const projectId = Number(client.resolveConfig().projectId);
      if (Number.isInteger(projectId) && projectId > 0) {
        await flagsmithRepository.upsertFeature(projectId, normalized);
      }
    }
    return normalized;
  }

  async function createFeature(input: CreateFeatureInput): Promise<FlagsmithFeatureDto> {
    const payload = {
      name: input.name.trim(),
      description: input.description ?? null,
      type: input.type ?? "STANDARD",
      default_enabled: input.defaultEnabled ?? false,
      initial_value: input.initialValue ?? null,
    };
    const created = await client.createFeature(payload);
    const normalized = normalizeFeature(created);
    if (flagsmithRepository) {
      const projectId = Number(client.resolveConfig().projectId);
      if (Number.isInteger(projectId) && projectId > 0) {
        await flagsmithRepository.upsertFeature(projectId, normalized);
      }
    }
    return normalized;
  }

  async function updateFeature(
    featureId: string | number,
    updates: UpdateFeatureInput
  ): Promise<FlagsmithFeatureDto> {
    const payload: Record<string, unknown> = {};
    if (updates.name !== undefined) payload.name = updates.name.trim();
    if (updates.description !== undefined) payload.description = updates.description;
    if (updates.defaultEnabled !== undefined) payload.default_enabled = updates.defaultEnabled;
    if (updates.initialValue !== undefined) payload.initial_value = updates.initialValue;
    if (updates.isArchived !== undefined) payload.is_archived = updates.isArchived;

    const updated = await client.updateFeature(featureId, payload);
    const normalized = normalizeFeature(updated);
    if (flagsmithRepository) {
      const projectId = Number(client.resolveConfig().projectId);
      if (Number.isInteger(projectId) && projectId > 0) {
        await flagsmithRepository.upsertFeature(projectId, normalized);
      }
    }
    return normalized;
  }

  async function getEnvironmentFeatureStates(
    environmentId: number
  ): Promise<FlagsmithFeatureStateDto[]> {
    const apiKey = await resolveEnvironmentApiKey(environmentId);
    const rawStates = await client.getEnvironmentFeatureStates(apiKey);
    return rawStates
      .filter((state) => !state.feature_segment && !state.identity)
      .map(normalizeFeatureState);
  }

  async function setEnvironmentFeatureState(
    environmentId: number,
    featureId: number,
    input: UpdateFeatureStateInput
  ): Promise<FlagsmithFeatureStateDto> {
    const apiKey = await resolveEnvironmentApiKey(environmentId);
    const rawStates = await client.getEnvironmentFeatureStates(apiKey);

    const defaultState = rawStates.find(
      (state) =>
        state.feature === featureId &&
        !state.feature_segment &&
        !state.identity
    );

    if (!defaultState) {
      throw new NotFoundError(
        `Feature ${featureId} state not found in environment ${environmentId}`,
        "FEATURE_STATE_NOT_FOUND"
      );
    }

    const payload: Record<string, unknown> = {};
    if (input.enabled !== undefined) payload.enabled = input.enabled;
    if (input.featureStateValue !== undefined) {
      payload.feature_state_value = input.featureStateValue;
    }

    try {
      const updated = await client.updateEnvironmentFeatureState(
        apiKey,
        defaultState.id,
        payload
      );
      return normalizeFeatureState(updated);
    } catch (error) {
      if (
        !(error instanceof FlagsmithApiError) ||
        error.code !== "FLAGSMITH_BAD_REQUEST"
      ) {
        throw error;
      }

      const nextEnabled = input.enabled ?? defaultState.enabled;
      const nextValue =
        input.featureStateValue !== undefined
          ? input.featureStateValue
          : defaultState.feature_state_value ?? null;

      const v2Updated = await client.updateEnvironmentFeatureV2(apiKey, featureId, {
        environment_default: {
          enabled: nextEnabled,
          value: toFlagsmithV2Value(nextValue),
        },
      });

      const resolvedValue = v2Updated.environment_default?.value?.value;
      return normalizeFeatureState({
        id: defaultState.id,
        feature: featureId,
        environment: defaultState.environment ?? environmentId,
        enabled: v2Updated.environment_default?.enabled ?? nextEnabled,
        feature_state_value:
          resolvedValue === "" ? null : (resolvedValue ?? nextValue),
        feature_segment: null,
        identity: null,
      });
    }
  }

  async function getFlagsmithOverview(): Promise<FlagsmithOverviewDto> {
    const [project, environments, features] = await Promise.all([
      getProject(),
      getEnvironments(),
      getFeatures(),
    ]);

    return {
      project,
      environments,
      features,
    };
  }

  async function forUser(userId: string): Promise<FlagsmithService> {
    if (!connectionsRepository) {
      return serviceApi;
    }
    const conn = await connectionsRepository.getFlagsmithConnection(userId);
    if (!conn || conn.record.status !== "CONNECTED") {
      throw new UnauthorizedError(
        "Flagsmith is not connected. Connect your Flagsmith credentials first.",
        "FLAGSMITH_NOT_CONNECTED"
      );
    }
    await connectionsRepository.touchFlagsmithSync(userId);
    return createFlagsmithService({
      client: createFlagsmithClient({
        config: {
          baseUrl: conn.record.apiUrl,
          apiToken: conn.apiToken,
          projectId: String(conn.record.projectId),
          timeoutMs: 10_000,
        },
      }),
      flagsmithRepository,
    });
  }

  const serviceApi: FlagsmithService = {
    getProject,
    getEnvironments,
    getFeatures,
    getFeature,
    createFeature,
    updateFeature,
    getEnvironmentFeatureStates,
    setEnvironmentFeatureState,
    getFlagsmithOverview,
    forUser,
  };

  return serviceApi;
}
