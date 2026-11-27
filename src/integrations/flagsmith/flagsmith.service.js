import { flagsmithGet } from "./flagsmith.client.js";
import { FlagsmithConfigError } from "./flagsmith.errors.js";

function requireProjectId() {
  const id = process.env.FLAGSMITH_PROJECT_ID;
  if (!id || !/^\d+$/.test(id)) {
    throw new FlagsmithConfigError("FLAGSMITH_PROJECT_ID is missing or not a number");
  }
  return id;
}

function normalizeProject(project) {
  return { id: project.id, name: project.name };
}

function normalizeEnvironment(environment) {
  return { id: environment.id, name: environment.name };
}

function normalizeFeature(feature) {
  return {
    id: feature.id,
    name: feature.name,
    description: feature.description ?? null,
    archived: feature.is_archived ?? feature.archived ?? false,
  };
}

function toList(data) {
  if (Array.isArray(data)) return data;
  return data?.results ?? [];
}

export async function getProject() {
  const id = requireProjectId();
  const project = await flagsmithGet(`/api/v1/projects/${id}/`);
  return normalizeProject(project);
}

export async function listEnvironments() {
  const id = requireProjectId();
  const data = await flagsmithGet(`/api/v1/projects/${id}/environments/`);
  return toList(data).map(normalizeEnvironment);
}

export async function listFeatures() {
  const id = requireProjectId();
  let path = `/api/v1/projects/${id}/features/`;
  const all = [];

  while (path) {
    const data = await flagsmithGet(path);
    all.push(...toList(data));
    if (data?.next) {
      const url = new URL(data.next);
      path = url.pathname + url.search;
    } else {
      path = null;
    }
  }
  return all.map(normalizeFeature);
}

export async function getProjectFlags() {
  const [project, environments, features] = await Promise.all([
    getProject(),
    listEnvironments(),
    listFeatures(),
  ]);
  return { project, environments, features };
}