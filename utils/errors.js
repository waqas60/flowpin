/**
 * Base application error with HTTP status code and machine-readable error code.
 */
export class AppError extends Error {
  constructor(message, statusCode = 500, code = "INTERNAL_ERROR") {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    this.code = code;
  }
}

/**
 * Thrown when required environment configuration is missing or invalid.
 */
export class ConfigurationError extends AppError {
  constructor(message, code = "CONFIGURATION_ERROR") {
    super(message, 500, code);
  }
}

/**
 * Thrown when a Flagsmith Management API request fails or returns an error.
 */
export class FlagsmithApiError extends AppError {
  constructor(message, statusCode = 502, code = "FLAGSMITH_API_ERROR") {
    super(message, statusCode, code);
  }
}
