import type {
  FlagsmithEnvironmentDto,
  FlagsmithFeatureDto,
  FlagsmithFeatureStateDto,
  FlagsmithProjectDto,
  RawFlagsmithEnvironment,
  RawFlagsmithFeature,
  RawFlagsmithFeatureState,
  RawFlagsmithProject,
} from "../../types/flagsmith.js";

export function normalizeProject(project: RawFlagsmithProject): FlagsmithProjectDto {
  return {
    id: project.id,
    name: project.name,
    uuid: project.uuid ?? null,
    organisation: project.organisation ?? null,
    hideDisabledFlags: project.hide_disabled_flags ?? null,
  };
}

/**
 * Intentionally excludes environment SDK `api_key`.
 */
export function normalizeEnvironment(
  environment: RawFlagsmithEnvironment
): FlagsmithEnvironmentDto {
  return {
    id: environment.id,
    name: environment.name,
    description: environment.description ?? null,
    project: environment.project ?? null,
  };
}

export function normalizeFeature(feature: RawFlagsmithFeature): FlagsmithFeatureDto {
  return {
    id: feature.id,
    name: feature.name,
    description: feature.description ?? null,
    type: feature.type ?? null,
    defaultEnabled: feature.default_enabled ?? null,
    initialValue: feature.initial_value ?? null,
    createdDate: feature.created_date ?? null,
    project: feature.project ?? null,
    isArchived: feature.is_archived ?? null,
    tags: Array.isArray(feature.tags) ? feature.tags : [],
  };
}

export function normalizeFeatureState(
  state: RawFlagsmithFeatureState
): FlagsmithFeatureStateDto {
  return {
    id: state.id,
    feature: state.feature,
    environment: state.environment ?? null,
    enabled: Boolean(state.enabled),
    featureStateValue: state.feature_state_value ?? null,
    featureSegment: state.feature_segment ?? null,
    identity: state.identity ?? null,
  };
}
