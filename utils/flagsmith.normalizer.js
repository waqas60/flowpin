/**
 * Normalizes a Flagsmith project object into a consistent shape.
 */
export function normalizeProject(project) {
  if (!project || typeof project !== "object") {
    return null;
  }

  return {
    id: project.id ?? null,
    name: project.name ?? null,
    uuid: project.uuid ?? null,
    organisation: project.organisation ?? null,
    hideDisabledFlags: project.hide_disabled_flags ?? null,
  };
}

/**
 * Normalizes a Flagsmith environment object into a consistent shape.
 * Intentionally excludes environment SDK keys (`api_key`).
 */
export function normalizeEnvironment(environment) {
  if (!environment || typeof environment !== "object") {
    return null;
  }

  return {
    id: environment.id ?? null,
    name: environment.name ?? null,
    description: environment.description ?? null,
    project: environment.project ?? null,
  };
}

/**
 * Normalizes a Flagsmith project-level feature flag object into a consistent shape.
 */
export function normalizeFeature(feature) {
  if (!feature || typeof feature !== "object") {
    return null;
  }

  return {
    id: feature.id ?? null,
    name: feature.name ?? null,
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

/**
 * Normalizes a Flagsmith environment-specific feature state object.
 */
export function normalizeFeatureState(state) {
  if (!state || typeof state !== "object") {
    return null;
  }

  return {
    id: state.id ?? null,
    feature: state.feature ?? null,
    environment: state.environment ?? null,
    enabled: Boolean(state.enabled),
    featureStateValue: state.feature_state_value ?? null,
    featureSegment: state.feature_segment ?? null,
    identity: state.identity ?? null,
  };
}
