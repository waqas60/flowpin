import { githubService as defaultGitHubService } from "../services/github.service.js";

/**
 * Creates Express controller handlers for GitHub integration routes.
 */
export function createGitHubController(service = defaultGitHubService) {
  async function getRepository(req, res, next) {
    try {
      const summary = await service.getRepositorySummary({
        owner: req.query.owner,
        repo: req.query.repo,
      });
      res.status(200).json({ success: true, data: summary });
    } catch (error) {
      next(error);
    }
  }

  async function listBranches(req, res, next) {
    try {
      const branches = await service.listBranches({
        owner: req.query.owner,
        repo: req.query.repo,
      });
      res.status(200).json({ success: true, data: branches });
    } catch (error) {
      next(error);
    }
  }

  return {
    getRepository,
    listBranches,
  };
}
