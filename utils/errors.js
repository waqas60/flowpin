/**
 * Base application error with HTTP status code and machine-readable error code.
 */
export class AppError extends Error {
  constructor(message, statusCode = 500, code = "INTERNAL_ERROR", details = null) {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    this.code = code;
    if (details) {
      this.details = details;
    }
  }
}

export class ConfigurationError extends AppError {
  constructor(message, code = "CONFIGURATION_ERROR") {
    super(message, 500, code);
  }
}

export class ValidationError extends AppError {
  constructor(message, code = "VALIDATION_ERROR", details = null) {
    super(message, 400, code, details);
  }
}

export class NotFoundError extends AppError {
  constructor(message, code = "NOT_FOUND") {
    super(message, 404, code);
  }
}

export class ConflictError extends AppError {
  constructor(message, code = "CONFLICT") {
    super(message, 409, code);
  }
}

export class DatabaseError extends AppError {
  constructor(message, code = "DATABASE_ERROR") {
    super(message, 503, code);
  }
}

export class FlagsmithApiError extends AppError {
  constructor(message, statusCode = 502, code = "FLAGSMITH_API_ERROR") {
    super(message, statusCode, code);
  }
}

export class GitHubApiError extends AppError {
  constructor(message, statusCode = 502, code = "GITHUB_API_ERROR") {
    super(message, statusCode, code);
  }
}
