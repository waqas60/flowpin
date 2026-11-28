import { workflowService as defaultWorkflowService } from "../services/workflow.service.js";

/**
 * Creates Express controller handlers for FlowPin workflow endpoints.
 */
export function createWorkflowController(service = defaultWorkflowService) {
  async function getContext(req, res, next) {
    try {
      const context = await service.getWorkflowContext({
        owner: req.query.owner,
        repo: req.query.repo,
        branch: req.query.branch,
      });
      res.status(200).json({ success: true, data: context });
    } catch (error) {
      next(error);
    }
  }

  async function startSnapshot(req, res, next) {
    try {
      const snapshot = await service.startWorkflowSnapshot(req.body);
      res.status(201).json({ success: true, data: snapshot });
    } catch (error) {
      next(error);
    }
  }

  async function listSnapshots(req, res, next) {
    try {
      const snapshots = await service.listWorkflowSnapshots({
        status: req.query.status,
        repositoryFullName: req.query.repo,
      });
      res.status(200).json({ success: true, data: snapshots });
    } catch (error) {
      next(error);
    }
  }

  async function getSnapshot(req, res, next) {
    try {
      const snapshot = await service.getWorkflowSnapshot(req.params.snapshotId);
      res.status(200).json({ success: true, data: snapshot });
    } catch (error) {
      next(error);
    }
  }

  async function updateSnapshotStatus(req, res, next) {
    try {
      const snapshot = await service.updateWorkflowSnapshotStatus(
        req.params.snapshotId,
        req.body.status
      );
      res.status(200).json({ success: true, data: snapshot });
    } catch (error) {
      next(error);
    }
  }

  async function completeSnapshot(req, res, next) {
    try {
      const snapshot = await service.completeWorkflowSnapshot(req.params.snapshotId);
      res.status(200).json({ success: true, data: snapshot });
    } catch (error) {
      next(error);
    }
  }

  return {
    getContext,
    startSnapshot,
    listSnapshots,
    getSnapshot,
    updateSnapshotStatus,
    completeSnapshot,
  };
}
