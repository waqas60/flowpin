import type { NextFunction, Response } from "express";
import type { AuthenticatedRequest } from "../middlewares/auth.middleware.js";
import type { ScannerService } from "../services/scanner.service.js";
import type { GitHubTargetInput } from "../services/github.service.js";

export function createScanController(service: ScannerService) {
  return {
    async runScan(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
      try {
        const scan = await service.runScan(req.body as GitHubTargetInput, req.user?.id);
        res.status(201).json({ success: true, data: scan });
      } catch (error) {
        next(error);
      }
    },

    async listScans(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
      try {
        const limit =
          req.query.limit !== undefined ? Number(req.query.limit) : undefined;
        const offset =
          req.query.offset !== undefined ? Number(req.query.offset) : undefined;
        const scans = await service.listScans(
          req.query.repo as string | undefined,
          { limit, offset },
          req.user?.id
        );
        res.status(200).json({ success: true, data: scans });
      } catch (error) {
        next(error);
      }
    },

    async getScan(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
      try {
        const scan = await service.getScanById(String(req.params.scanId), req.user?.id);
        res.status(200).json({ success: true, data: scan });
      } catch (error) {
        next(error);
      }
    },

    async getScanImpact(
      req: AuthenticatedRequest,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const impact = await service.getScanImpact(String(req.params.scanId), req.user?.id);
        res.status(200).json({ success: true, data: impact });
      } catch (error) {
        next(error);
      }
    },
  };
}
