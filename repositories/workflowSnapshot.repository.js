import mongoose from "mongoose";
import {
  WorkflowSnapshot,
  formatSnapshotDocument,
} from "../models/workflowSnapshot.model.js";
import {
  ConflictError,
  DatabaseError,
  ValidationError,
} from "../utils/errors.js";

function mapDatabaseError(error) {
  if (error?.code === 11000) {
    return new ConflictError(
      "A workflow snapshot with this snapshotId already exists",
      "DUPLICATE_SNAPSHOT_ID"
    );
  }
  if (error?.name === "ValidationError" || error?.name === "CastError") {
    return new ValidationError(
      "Invalid workflow snapshot data",
      "SNAPSHOT_VALIDATION_ERROR"
    );
  }
  return new DatabaseError(
    "Database operation failed while accessing workflow snapshots",
    "DATABASE_OPERATION_FAILED"
  );
}

/**
 * Creates a repository for persistent WorkflowSnapshot database operations.
 */
export function createWorkflowSnapshotRepository({
  model = WorkflowSnapshot,
  connection = null,
} = {}) {
  function assertDatabaseReady() {
    const activeConnection = connection ?? mongoose.connection;
    if (activeConnection && activeConnection.readyState !== 1) {
      throw new DatabaseError(
        "Database connection is not ready",
        "DATABASE_UNAVAILABLE"
      );
    }
  }

  return {
    async create(snapshotData) {
      assertDatabaseReady();
      try {
        const created = await model.create({
          snapshotId: snapshotData.id,
          workflowName: snapshotData.workflowName,
          environmentId: snapshotData.environmentId,
          repository: snapshotData.repository,
          flags: snapshotData.flags,
          status: snapshotData.status ?? "active",
          completedAt: snapshotData.completedAt ?? null,
        });
        const plain = typeof created.toObject === "function" ? created.toObject() : created;
        return formatSnapshotDocument(plain);
      } catch (error) {
        throw mapDatabaseError(error);
      }
    },

    async findAll({ status, repositoryFullName } = {}) {
      assertDatabaseReady();
      const filter = {};
      if (status) {
        filter.status = status;
      }
      if (repositoryFullName) {
        filter["repository.fullName"] = repositoryFullName;
      }

      try {
        const docs = await model.find(filter).sort({ createdAt: -1 }).lean();
        return docs.map(formatSnapshotDocument);
      } catch (error) {
        throw mapDatabaseError(error);
      }
    },

    async findBySnapshotId(snapshotId) {
      assertDatabaseReady();
      try {
        const doc = await model.findOne({ snapshotId }).lean();
        return formatSnapshotDocument(doc);
      } catch (error) {
        throw mapDatabaseError(error);
      }
    },

    async updateStatus(snapshotId, { status, completedAt = undefined }) {
      assertDatabaseReady();
      const setFields = { status };
      if (completedAt !== undefined) {
        setFields.completedAt = completedAt;
      }

      try {
        const updated = await model
          .findOneAndUpdate(
            { snapshotId },
            { $set: setFields },
            { new: true, runValidators: true }
          )
          .lean();
        return formatSnapshotDocument(updated);
      } catch (error) {
        throw mapDatabaseError(error);
      }
    },
  };
}
