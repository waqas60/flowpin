import mongoose from "mongoose";

export const WORKFLOW_STATUSES = Object.freeze([
  "active",
  "completed",
  "failed",
  "cancelled",
]);

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const repositorySubSchema = new mongoose.Schema(
  {
    id: { type: Number, default: null },
    owner: { type: String, required: true, trim: true },
    name: { type: String, required: true, trim: true },
    fullName: { type: String, required: true, trim: true },
    defaultBranch: { type: String, default: null, trim: true },
    branch: { type: String, required: true, trim: true },
    commitSha: { type: String, required: true, trim: true },
    htmlUrl: { type: String, default: null, trim: true },
  },
  { _id: false }
);

function isValidFlagsMap(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  return Object.values(value).every(
    (entry) =>
      entry &&
      typeof entry === "object" &&
      !Array.isArray(entry) &&
      typeof entry.enabled === "boolean"
  );
}

const workflowSnapshotSchema = new mongoose.Schema(
  {
    snapshotId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      validate: {
        validator: (val) => UUID_PATTERN.test(val),
        message: "snapshotId must be a valid UUID",
      },
    },
    workflowName: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 120,
    },
    environmentId: {
      type: Number,
      required: true,
      min: 1,
    },
    repository: {
      type: repositorySubSchema,
      required: true,
    },
    flags: {
      type: mongoose.Schema.Types.Mixed,
      required: true,
      validate: {
        validator: isValidFlagsMap,
        message: "flags must be a map of feature flag states",
      },
    },
    status: {
      type: String,
      enum: WORKFLOW_STATUSES,
      default: "active",
      required: true,
    },
    completedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    collection: "workflow_snapshots",
  }
);

workflowSnapshotSchema.index({ status: 1, createdAt: -1 });
workflowSnapshotSchema.index({ "repository.fullName": 1, createdAt: -1 });
workflowSnapshotSchema.index({ createdAt: -1 });

/**
 * Converts a Mongoose document or lean record into the public API snapshot shape.
 */
export function formatSnapshotDocument(doc) {
  if (!doc) {
    return null;
  }

  return {
    id: doc.snapshotId,
    workflowName: doc.workflowName,
    status: doc.status,
    environmentId: doc.environmentId,
    repository: {
      id: doc.repository?.id ?? null,
      owner: doc.repository?.owner ?? null,
      name: doc.repository?.name ?? null,
      fullName: doc.repository?.fullName ?? null,
      defaultBranch: doc.repository?.defaultBranch ?? null,
      branch: doc.repository?.branch ?? null,
      commitSha: doc.repository?.commitSha ?? null,
      htmlUrl: doc.repository?.htmlUrl ?? null,
    },
    flags: doc.flags ?? {},
    createdAt:
      doc.createdAt instanceof Date
        ? doc.createdAt.toISOString()
        : doc.createdAt ?? null,
    updatedAt:
      doc.updatedAt instanceof Date
        ? doc.updatedAt.toISOString()
        : doc.updatedAt ?? null,
    completedAt:
      doc.completedAt instanceof Date
        ? doc.completedAt.toISOString()
        : doc.completedAt ?? null,
  };
}

export const WorkflowSnapshot =
  mongoose.models.WorkflowSnapshot ||
  mongoose.model("WorkflowSnapshot", workflowSnapshotSchema);
