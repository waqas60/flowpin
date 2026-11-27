import { AppError } from "../utils/errors.js";

/**
 * Central Express error-handling middleware.
 * Ensures consistent JSON error responses without exposing secrets or stack traces.
 */
export function errorMiddleware(err, req, res, next) {
  if (res.headersSent) {
    return next(err);
  }

  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      success: false,
      error: {
        code: err.code,
        message: err.message,
      },
    });
  }

  return res.status(500).json({
    success: false,
    error: {
      code: "INTERNAL_ERROR",
      message: "An unexpected internal error occurred",
    },
  });
}
