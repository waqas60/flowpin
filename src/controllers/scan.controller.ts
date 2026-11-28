import type { NextFunction, Request, Response } from "express";
import type { ScannerService } from "../services/scanner.service.js";
import type { GitHubTargetInput } from "../services/github.service.js";

export function createScanController(service: ScannerService) {
  return {
    async runScan(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const scan = await service.runScan(req.body as GitHubTargetInput);
        res.status(201).json({ success: true, data: scan });
      } catch (error) {
        next(error);
      }
    },

    async listScans(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const scans = await service.listScans(req.query.repo as string | undefined);
        res.status(200).json({ success: true, data: scans });
      } catch (error) {
        next(error);
      }
    },

    async getScan(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const scan = await service.getScanById(String(req.params.scanId));
        res.status(200).json({ success: true, data: scan });
      } catch (error) {
        next(error);
      }
    },

    async getScanImpact(
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const impact = await service.getScanImpact(String(req.params.scanId));
        res.status(200).json({ success: true, data: impact });
      } catch (error) {
        next(error);
      }
    },
  };
}
