import type { NextFunction, Response } from "express";
import type { AuthenticatedRequest } from "../middlewares/auth.middleware.js";
import type { GitHubService } from "../services/github.service.js";

export function createGitHubController(service: GitHubService) {
  async function resolveService(req: AuthenticatedRequest): Promise<GitHubService> {
    if (req.user?.id && service.forUser) {
      return service.forUser(req.user.id);
    }
    return service;
  }

  return {
    async listInstallations(
      req: AuthenticatedRequest,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const active = await resolveService(req);
        const repositories = await active.listInstalledRepositories();
        res.status(200).json({ success: true, data: repositories });
      } catch (error) {
        next(error);
      }
    },

    async getRepository(
      req: AuthenticatedRequest,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const active = await resolveService(req);
        const summary = await active.getRepositorySummary({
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
      req: AuthenticatedRequest,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const active = await resolveService(req);
        const branches = await active.listBranches({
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
