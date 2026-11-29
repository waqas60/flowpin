import type { NextFunction, Request, Response } from "express";
import { Prisma } from "@prisma/client";
import { AppError, NotFoundError } from "../utils/errors.js";

export function notFoundMiddleware(
  req: Request,
  _res: Response,
  next: NextFunction
): void {
  next(
    new NotFoundError(
      `Route not found: ${req.method} ${req.originalUrl}`,
      "ROUTE_NOT_FOUND"
    )
  );
}

export function errorMiddleware(
  err: unknown,
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (res.headersSent) {
    next(err);
    return;
  }

  if (
    err instanceof SyntaxError &&
    "status" in err &&
    (err as { status?: number }).status === 400 &&
    "body" in err
  ) {
    res.status(400).json({
      success: false,
      error: {
        code: "INVALID_JSON",
        message: "Request body contains invalid JSON",
      },
    });
    return;
  }

  if (err instanceof AppError) {
    const errorPayload: { code: string; message: string; details?: unknown } = {
      code: err.code,
      message: err.message,
    };
    if (err.details !== undefined) {
      errorPayload.details = err.details;
    }
    res.status(err.statusCode).json({
      success: false,
      error: errorPayload,
    });
    return;
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2021" || err.code === "P2022") {
      res.status(503).json({
        success: false,
        error: {
          code: "DATABASE_MIGRATION_REQUIRED",
          message: "Database schema is behind this app. Run `npx prisma migrate deploy`, then retry.",
        },
      });
      return;
    }
    if (err.code === "P2002") {
      res.status(409).json({
        success: false,
        error: {
          code: "CONFLICT",
          message: "A record with this unique identifier already exists",
        },
      });
      return;
    }
    if (err.code === "P2025") {
      res.status(404).json({
        success: false,
        error: {
          code: "NOT_FOUND",
          message: "Requested database record was not found",
        },
      });
      return;
    }
    res.status(503).json({
      success: false,
      error: {
        code: "DATABASE_ERROR",
        message: "Database operation failed",
      },
    });
    return;
  }

  if (err instanceof Prisma.PrismaClientInitializationError) {
    res.status(503).json({
      success: false,
      error: {
        code: "DATABASE_UNAVAILABLE",
        message: "PostgreSQL database connection is unavailable",
      },
    });
    return;
  }

  if (process.env.NODE_ENV !== "test") {
    const safeMessage = err instanceof Error ? err.message : "Unexpected error";
    console.error(`[Error] ${req.method} ${req.originalUrl}: ${safeMessage}`);
  }

  res.status(500).json({
    success: false,
    error: {
      code: "INTERNAL_ERROR",
      message: "An unexpected internal error occurred",
    },
  });
}
