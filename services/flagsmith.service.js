import { createFlagsmithClient } from "../clients/flagsmith.client.js";
import {
  normalizeEnvironment,
  normalizeFeature,
  normalizeProject,
} from "../utils/flagsmith.normalizer.js";

/**
 * Creates the Flagsmith service layer coordinating API calls and normalization.
 */
export function createFlagsmithService({ client = createFlagsmithClient() } = {}) {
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
    getFlagsmithOverview,
  };
}

export const flagsmithService = createFlagsmithService();
