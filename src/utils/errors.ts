export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(
    message: string,
    statusCode = 500,
    code = "INTERNAL_ERROR",
    details?: unknown
  ) {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    this.code = code;
    if (details !== undefined) {
      this.details = details;
    }
  }
}

export class ConfigurationError extends AppError {
  constructor(message: string, code = "CONFIGURATION_ERROR") {
    super(message, 500, code);
  }
}

export class ValidationError extends AppError {
  constructor(message: string, code = "VALIDATION_ERROR", details?: unknown) {
    super(message, 400, code, details);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message: string, code = "UNAUTHORIZED") {
    super(message, 401, code);
  }
}

export class NotFoundError extends AppError {
  constructor(message: string, code = "NOT_FOUND") {
    super(message, 404, code);
  }
}

export class ConflictError extends AppError {
  constructor(message: string, code = "CONFLICT") {
    super(message, 409, code);
  }
}

export class DatabaseError extends AppError {
  constructor(message: string, code = "DATABASE_ERROR") {
    super(message, 503, code);
  }
}

export class FlagsmithApiError extends AppError {
  constructor(message: string, statusCode = 502, code = "FLAGSMITH_API_ERROR") {
    super(message, statusCode, code);
  }
}

export class GitHubApiError extends AppError {
  constructor(message: string, statusCode = 502, code = "GITHUB_API_ERROR") {
    super(message, statusCode, code);
  }
}
