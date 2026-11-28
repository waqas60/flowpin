import { ValidationError } from "../utils/errors.js";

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
