import { AppError, NotFoundError } from "../utils/errors.js";

/**
 * Handles unmatched routes cleanly with a structured 404 response.
 */
export function notFoundMiddleware(req, res, next) {
  next(new NotFoundError(`Route not found: ${req.method} ${req.originalUrl}`, "ROUTE_NOT_FOUND"));
}

/**
 * Central Express error-handling middleware.
 * Ensures consistent JSON error responses without exposing secrets or stack traces.
 */
export function errorMiddleware(err, req, res, next) {
  if (res.headersSent) {
    return next(err);
  }

  if (err instanceof SyntaxError && err.status === 400 && "body" in err) {
    return res.status(400).json({
      success: false,
      error: {
        code: "INVALID_JSON",
        message: "Request body contains invalid JSON",
      },
    });
  }

  if (err instanceof AppError) {
    const payload = {
      code: err.code,
      message: err.message,
    };
    if (err.details) {
      payload.details = err.details;
    }
    return res.status(err.statusCode).json({
      success: false,
      error: payload,
    });
  }

  if (process.env.NODE_ENV !== "test") {
    console.error(`[Error] ${req.method} ${req.originalUrl}:`, err?.message || "Unexpected error");
  }

  return res.status(500).json({
    success: false,
    error: {
      code: "INTERNAL_ERROR",
      message: "An unexpected internal error occurred",
    },
  });
}
