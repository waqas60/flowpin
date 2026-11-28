import type { NextFunction, Response } from "express";
import type { AuthenticatedRequest } from "../middlewares/auth.middleware.js";
import type { WorkflowService } from "../services/workflow.service.js";
import type {
  StartWorkflowSnapshotInput,
  WorkflowStatusValue,
} from "../types/workflow.js";

export function createWorkflowController(service: WorkflowService) {
  return {
    async getContext(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
      try {
        const context = await service.getWorkflowContext(
          {
            owner: req.query.owner as string | undefined,
            repo: req.query.repo as string | undefined,
            branch: req.query.branch as string | undefined,
          },
          req.user?.id
        );
        res.status(200).json({ success: true, data: context });
      } catch (error) {
        next(error);
      }
    },

    async startSnapshot(
      req: AuthenticatedRequest,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const snapshot = await service.startWorkflowSnapshot(
          req.body as StartWorkflowSnapshotInput,
          req.user?.id
        );
        res.status(201).json({ success: true, data: snapshot });
      } catch (error) {
        next(error);
      }
    },

    async listSnapshots(
      req: AuthenticatedRequest,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const snapshots = await service.listWorkflowSnapshots({
          userId: req.user?.id,
          status: req.query.status as WorkflowStatusValue | undefined,
          repositoryFullName: req.query.repo as string | undefined,
          branch: req.query.branch as string | undefined,
          workflowId: req.query.workflowId as string | undefined,
        });
        res.status(200).json({ success: true, data: snapshots });
      } catch (error) {
        next(error);
      }
    },

    async listWorkflows(
      req: AuthenticatedRequest,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const workflows = await service.listWorkflows({
          userId: req.user?.id,
          status: req.query.status as WorkflowStatusValue | undefined,
          repositoryFullName: req.query.repo as string | undefined,
        });
        res.status(200).json({ success: true, data: workflows });
      } catch (error) {
        next(error);
      }
    },

    async getSnapshot(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
      try {
        const snapshot = await service.getWorkflowSnapshot(
          String(req.params.snapshotId),
          req.user?.id
        );
        res.status(200).json({ success: true, data: snapshot });
      } catch (error) {
        next(error);
      }
    },

    async updateSnapshotStatus(
      req: AuthenticatedRequest,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const body = req.body as { status: WorkflowStatusValue };
        const snapshot = await service.updateWorkflowSnapshotStatus(
          String(req.params.snapshotId),
          body.status,
          req.user?.id
        );
        res.status(200).json({ success: true, data: snapshot });
      } catch (error) {
        next(error);
      }
    },

    async completeSnapshot(
      req: AuthenticatedRequest,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const snapshot = await service.completeWorkflowSnapshot(
          String(req.params.snapshotId),
          req.user?.id
        );
        res.status(200).json({ success: true, data: snapshot });
      } catch (error) {
        next(error);
      }
    },
  };
}
