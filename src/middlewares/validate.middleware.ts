import type { NextFunction, Request, Response } from "express";
import type { z } from "zod";
import { ValidationError } from "../utils/errors.js";

function formatErrors(error: z.ZodError): string[] {
  return error.issues.map((issue) => {
    const path = issue.path.length > 0 ? `${issue.path.join(".")}: ` : "";
    return `${path}${issue.message}`;
  });
}

export function validateBody<T extends z.ZodTypeAny>(schema: T) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (
      req.body === null ||
      typeof req.body !== "object" ||
      Array.isArray(req.body)
    ) {
      next(new ValidationError("Request body must be a JSON object", "INVALID_BODY"));
      return;
    }

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      next(
        new ValidationError(
          "Request body validation failed",
          "VALIDATION_ERROR",
          formatErrors(parsed.error)
        )
      );
      return;
    }

    req.body = parsed.data;
    next();
  };
}

export function validateQuery<T extends z.ZodTypeAny>(schema: T) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const parsed = schema.safeParse(req.query);
    if (!parsed.success) {
      next(
        new ValidationError(
          "Query parameter validation failed",
          "VALIDATION_ERROR",
          formatErrors(parsed.error)
        )
      );
      return;
    }

    Object.assign(req.query, parsed.data);
    next();
  };
}

export function validateParams<T extends z.ZodTypeAny>(schema: T) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const parsed = schema.safeParse(req.params);
    if (!parsed.success) {
      next(
        new ValidationError(
          formatErrors(parsed.error)[0] ?? "Invalid route parameter",
          "INVALID_PARAMETER",
          formatErrors(parsed.error)
        )
      );
      return;
    }

    Object.assign(req.params, parsed.data);
    next();
  };
}
