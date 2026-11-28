import type { NextFunction, Request, Response } from "express";
import type { WorkflowService } from "../services/workflow.service.js";
import type {
  StartWorkflowSnapshotInput,
  WorkflowStatusValue,
} from "../types/workflow.js";

export function createWorkflowController(service: WorkflowService) {
  return {
    async getContext(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const context = await service.getWorkflowContext({
          owner: req.query.owner as string | undefined,
          repo: req.query.repo as string | undefined,
          branch: req.query.branch as string | undefined,
        });
        res.status(200).json({ success: true, data: context });
      } catch (error) {
        next(error);
      }
    },

    async startSnapshot(
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const snapshot = await service.startWorkflowSnapshot(
          req.body as StartWorkflowSnapshotInput
        );
        res.status(201).json({ success: true, data: snapshot });
      } catch (error) {
        next(error);
      }
    },

    async listSnapshots(
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const snapshots = await service.listWorkflowSnapshots({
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
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const workflows = await service.listWorkflows({
          status: req.query.status as WorkflowStatusValue | undefined,
          repositoryFullName: req.query.repo as string | undefined,
        });
        res.status(200).json({ success: true, data: workflows });
      } catch (error) {
        next(error);
      }
    },

    async getSnapshot(req: Request, res: Response, next: NextFunction): Promise<void> {
      try {
        const snapshot = await service.getWorkflowSnapshot(
          String(req.params.snapshotId)
        );
        res.status(200).json({ success: true, data: snapshot });
      } catch (error) {
        next(error);
      }
    },

    async updateSnapshotStatus(
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const body = req.body as { status: WorkflowStatusValue };
        const snapshot = await service.updateWorkflowSnapshotStatus(
          String(req.params.snapshotId),
          body.status
        );
        res.status(200).json({ success: true, data: snapshot });
      } catch (error) {
        next(error);
      }
    },

    async completeSnapshot(
      req: Request,
      res: Response,
      next: NextFunction
    ): Promise<void> {
      try {
        const snapshot = await service.completeWorkflowSnapshot(
          String(req.params.snapshotId)
        );
        res.status(200).json({ success: true, data: snapshot });
      } catch (error) {
        next(error);
      }
    },
  };
}
