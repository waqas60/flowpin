import { createFlagsmithClient } from "../clients/flagsmith.client.js";
import { NotFoundError } from "../utils/errors.js";
import {
  normalizeEnvironment,
  normalizeFeature,
  normalizeFeatureState,
  normalizeProject,
} from "../utils/flagsmith.normalizer.js";

/**
 * Creates the Flagsmith service layer coordinating API calls and normalization.
 */
export function createFlagsmithService({ client = createFlagsmithClient() } = {}) {
  async function resolveEnvironmentApiKey(environmentId) {
    const numericEnvId = Number(environmentId);
    const rawEnvironments = await client.getEnvironments();
    const target = rawEnvironments.find((env) => env.id === numericEnvId);

    if (!target || !target.api_key) {
      throw new NotFoundError(
        `Flagsmith environment ${environmentId} was not found`,
        "ENVIRONMENT_NOT_FOUND"
      );
    }

    return target.api_key;
  }

  async function getProject() {
    const rawProject = await client.getProject();
    return normalizeProject(rawProject);
  }

  async function getEnvironments() {
    const rawEnvironments = await client.getEnvironments();
    return rawEnvironments.map(normalizeEnvironment).filter(Boolean);
  }

  async function getFeatures() {
    const rawFeatures = await client.getFeatures();
    return rawFeatures.map(normalizeFeature).filter(Boolean);
  }

  async function getFeature(featureId) {
    const rawFeature = await client.getFeature(featureId);
    return normalizeFeature(rawFeature);
  }

  async function createFeature({
    name,
    description = null,
    type = "STANDARD",
    defaultEnabled = false,
    initialValue = null,
  }) {
    const payload = {
      name: name.trim(),
      description,
      type,
      default_enabled: defaultEnabled,
      initial_value: initialValue,
    };
    const created = await client.createFeature(payload);
    return normalizeFeature(created);
  }

  async function updateFeature(featureId, updates) {
    const payload = {};
    if (updates.name !== undefined) payload.name = updates.name.trim();
    if (updates.description !== undefined) payload.description = updates.description;
    if (updates.defaultEnabled !== undefined) payload.default_enabled = updates.defaultEnabled;
    if (updates.initialValue !== undefined) payload.initial_value = updates.initialValue;
    if (updates.isArchived !== undefined) payload.is_archived = updates.isArchived;

    const updated = await client.updateFeature(featureId, payload);
    return normalizeFeature(updated);
  }

  async function getEnvironmentFeatureStates(environmentId) {
    const apiKey = await resolveEnvironmentApiKey(environmentId);
    const rawStates = await client.getEnvironmentFeatureStates(apiKey);
    return rawStates
      .filter((state) => !state.feature_segment && !state.identity)
      .map(normalizeFeatureState)
      .filter(Boolean);
  }

  async function setEnvironmentFeatureState(
    environmentId,
    featureId,
    { enabled, featureStateValue }
  ) {
    const numericFeatureId = Number(featureId);
    const apiKey = await resolveEnvironmentApiKey(environmentId);
    const rawStates = await client.getEnvironmentFeatureStates(apiKey);

    const defaultState = rawStates.find(
      (state) =>
        state.feature === numericFeatureId &&
        !state.feature_segment &&
        !state.identity
    );

    if (!defaultState) {
      throw new NotFoundError(
        `Feature ${featureId} state not found in environment ${environmentId}`,
        "FEATURE_STATE_NOT_FOUND"
      );
    }

    const payload = {};
    if (enabled !== undefined) payload.enabled = enabled;
    if (featureStateValue !== undefined) payload.feature_state_value = featureStateValue;

    const updated = await client.updateEnvironmentFeatureState(
      apiKey,
      defaultState.id,
      payload
    );
    return normalizeFeatureState(updated);
  }

  async function getFlagsmithOverview() {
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

  return {
    getProject,
    getEnvironments,
    getFeatures,
    getFeature,
    createFeature,
    updateFeature,
    getEnvironmentFeatureStates,
    setEnvironmentFeatureState,
    getFlagsmithOverview,
  };
}

export const flagsmithService = createFlagsmithService();
