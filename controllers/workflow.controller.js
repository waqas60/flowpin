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

  function listSnapshots(req, res) {
    const snapshots = service.listWorkflowSnapshots();
    res.status(200).json({ success: true, data: snapshots });
  }

  function getSnapshot(req, res, next) {
    try {
      const snapshot = service.getWorkflowSnapshot(req.params.snapshotId);
      res.status(200).json({ success: true, data: snapshot });
    } catch (error) {
      next(error);
    }
  }

  function completeSnapshot(req, res, next) {
    try {
      const snapshot = service.completeWorkflowSnapshot(req.params.snapshotId);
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
    completeSnapshot,
  };
}
