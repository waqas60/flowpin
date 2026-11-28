import type { NextFunction, Request, Response } from "express";
import type { GitHubService } from "../services/github.service.js";

export function createGitHubController(service: GitHubService) {
  return {
    async listInstallations(
      _req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const repositories = await service.listInstalledRepositories();
        res.status(200).json({ success: true, data: repositories });
      } catch (error) {
        next(error);
      }
    },

    async getRepository(
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const summary = await service.getRepositorySummary({
          owner: req.query.owner as string | undefined,
          repo: req.query.repo as string | undefined,
          branch: req.query.branch as string | undefined,
        });
        res.status(200).json({ success: true, data: summary });
      } catch (error) {
        next(error);
      }
    },

    async listBranches(
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const branches = await service.listBranches({
          owner: req.query.owner as string | undefined,
          repo: req.query.repo as string | undefined,
        });
        res.status(200).json({ success: true, data: branches });
      } catch (error) {
        next(error);
      }
    },
  };
}
