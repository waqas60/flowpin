import { ValidationError } from "../utils/errors.js";
import { WORKFLOW_STATUSES } from "../models/workflowSnapshot.model.js";

const VALID_FEATURE_TYPES = new Set(["STANDARD", "MULTIVARIATE"]);

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isValidFlagValue(value) {
  return (
    value === null ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  );
}

/**
 * Validates that a route parameter is a positive integer ID.
 */
export function validatePositiveIntParam(paramName) {
  return (req, res, next) => {
    const raw = req.params?.[paramName];
    if (!raw || !/^[1-9]\d*$/.test(String(raw))) {
      return next(
        new ValidationError(
          `Invalid ${paramName}: must be a positive integer`,
          "INVALID_PARAMETER"
        )
      );
    }
    next();
  };
}

/**
 * Ensures the request body is a non-empty plain JSON object.
 */
export function requireJsonBody(req, res, next) {
  if (!isPlainObject(req.body) || Object.keys(req.body).length === 0) {
    return next(
      new ValidationError(
        "Request body must be a non-empty JSON object",
        "INVALID_BODY"
      )
    );
  }
  next();
}

/**
 * Validates payload for creating a global Flagsmith feature flag.
 */
export function validateCreateFeatureBody(req, res, next) {
  const { name, description, type, defaultEnabled, initialValue } = req.body;
  const errors = [];

  if (typeof name !== "string" || name.trim().length === 0) {
    errors.push("name is required and must be a non-empty string");
  }
  if (description !== undefined && description !== null && typeof description !== "string") {
    errors.push("description must be a string or null");
  }
  if (type !== undefined && !VALID_FEATURE_TYPES.has(type)) {
    errors.push("type must be STANDARD or MULTIVARIATE");
  }
  if (defaultEnabled !== undefined && typeof defaultEnabled !== "boolean") {
    errors.push("defaultEnabled must be a boolean");
  }
  if (initialValue !== undefined && !isValidFlagValue(initialValue)) {
    errors.push("initialValue must be a string, number, boolean, or null");
  }

  if (errors.length > 0) {
    return next(new ValidationError("Invalid feature flag payload", "VALIDATION_ERROR", errors));
  }
  next();
}

/**
 * Validates payload for updating a global Flagsmith feature flag definition.
 */
export function validateUpdateFeatureBody(req, res, next) {
  const { name, description, defaultEnabled, initialValue, isArchived } = req.body;
  const errors = [];
  const hasAnyField =
    name !== undefined ||
    description !== undefined ||
    defaultEnabled !== undefined ||
    initialValue !== undefined ||
    isArchived !== undefined;

  if (!hasAnyField) {
    return next(
      new ValidationError(
        "At least one updatable field (name, description, defaultEnabled, initialValue, isArchived) is required",
        "VALIDATION_ERROR"
      )
    );
  }

  if (name !== undefined && (typeof name !== "string" || name.trim().length === 0)) {
    errors.push("name must be a non-empty string");
  }
  if (description !== undefined && description !== null && typeof description !== "string") {
    errors.push("description must be a string or null");
  }
  if (defaultEnabled !== undefined && typeof defaultEnabled !== "boolean") {
    errors.push("defaultEnabled must be a boolean");
  }
  if (initialValue !== undefined && !isValidFlagValue(initialValue)) {
    errors.push("initialValue must be a string, number, boolean, or null");
  }
  if (isArchived !== undefined && typeof isArchived !== "boolean") {
    errors.push("isArchived must be a boolean");
  }

  if (errors.length > 0) {
    return next(new ValidationError("Invalid feature flag update payload", "VALIDATION_ERROR", errors));
  }
  next();
}

/**
 * Validates payload for toggling or updating an environment-specific feature state.
 */
export function validateFeatureStateBody(req, res, next) {
  const { enabled, featureStateValue } = req.body;
  const errors = [];

  if (enabled === undefined && featureStateValue === undefined) {
    return next(
      new ValidationError(
        "At least one of enabled or featureStateValue is required",
        "VALIDATION_ERROR"
      )
    );
  }

  if (enabled !== undefined && typeof enabled !== "boolean") {
    errors.push("enabled must be a boolean");
  }
  if (featureStateValue !== undefined && !isValidFlagValue(featureStateValue)) {
    errors.push("featureStateValue must be a string, number, boolean, or null");
  }

  if (errors.length > 0) {
    return next(new ValidationError("Invalid feature state payload", "VALIDATION_ERROR", errors));
  }
  next();
}

const GITHUB_SLUG_PATTERN = /^[A-Za-z0-9_.-]+$/;
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Validates optional `owner` and `repo` query parameters (must be provided together if specified).
 */
export function validateOptionalRepoQuery(req, res, next) {
  const { owner, repo } = req.query || {};
  const hasOwner = owner !== undefined;
  const hasRepo = repo !== undefined;

  if (hasOwner !== hasRepo) {
    return next(
      new ValidationError(
        "Both owner and repo query parameters must be provided together",
        "VALIDATION_ERROR"
      )
    );
  }

  if (hasOwner && (!GITHUB_SLUG_PATTERN.test(String(owner)) || !GITHUB_SLUG_PATTERN.test(String(repo)))) {
    return next(
      new ValidationError(
        "Invalid GitHub owner or repo name format",
        "VALIDATION_ERROR"
      )
    );
  }

  next();
}

/**
 * Validates a UUID route parameter.
 */
export function validateUuidParam(paramName) {
  return (req, res, next) => {
    const raw = req.params?.[paramName];
    if (!raw || !UUID_PATTERN.test(String(raw))) {
      return next(
        new ValidationError(
          `Invalid ${paramName}: must be a valid UUID`,
          "INVALID_PARAMETER"
        )
      );
    }
    next();
  };
}

/**
 * Validates payload for starting a pinned FlowPin workflow snapshot.
 */
export function validateWorkflowSnapshotBody(req, res, next) {
  const { environmentId, workflowName, owner, repo, branch } = req.body;
  const errors = [];

  if (
    environmentId === undefined ||
    !Number.isInteger(Number(environmentId)) ||
    Number(environmentId) <= 0
  ) {
    errors.push("environmentId is required and must be a positive integer");
  }

  if (
    workflowName !== undefined &&
    (typeof workflowName !== "string" || workflowName.trim().length === 0)
  ) {
    errors.push("workflowName must be a non-empty string");
  }

  if ((owner !== undefined) !== (repo !== undefined)) {
    errors.push("owner and repo must be provided together");
  } else if (
    owner !== undefined &&
    (!GITHUB_SLUG_PATTERN.test(String(owner)) || !GITHUB_SLUG_PATTERN.test(String(repo)))
  ) {
    errors.push("owner and repo must be valid GitHub identifiers");
  }

  if (
    branch !== undefined &&
    (typeof branch !== "string" || branch.trim().length === 0 || /\s/.test(branch))
  ) {
    errors.push("branch must be a non-empty string without spaces");
  }

  if (errors.length > 0) {
    return next(new ValidationError("Invalid workflow snapshot payload", "VALIDATION_ERROR", errors));
  }
  next();
}

/**
 * Validates payload for updating a workflow snapshot's status.
 */
export function validateWorkflowStatusBody(req, res, next) {
  const { status } = req.body;
  if (typeof status !== "string" || !WORKFLOW_STATUSES.includes(status)) {
    return next(
      new ValidationError(
        `status must be one of: ${WORKFLOW_STATUSES.join(", ")}`,
        "VALIDATION_ERROR"
      )
    );
  }
  next();
}

/**
 * Validates optional query filters when listing workflow snapshots.
 */
export function validateWorkflowListQuery(req, res, next) {
  const { status } = req.query || {};
  if (status !== undefined && !WORKFLOW_STATUSES.includes(String(status))) {
    return next(
      new ValidationError(
        `status query filter must be one of: ${WORKFLOW_STATUSES.join(", ")}`,
        "VALIDATION_ERROR"
      )
    );
  }
  next();
}
