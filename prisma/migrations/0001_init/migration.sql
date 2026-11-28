-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "WorkflowStatus" AS ENUM ('ACTIVE', 'COMPLETED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ScanStatus" AS ENUM ('PENDING', 'COMPLETED', 'FAILED');

-- CreateTable
CREATE TABLE "repositories" (
    "id" SERIAL NOT NULL,
    "githubRepoId" INTEGER,
    "owner" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "defaultBranch" TEXT NOT NULL DEFAULT 'main',
    "isPrivate" BOOLEAN NOT NULL DEFAULT false,
    "htmlUrl" TEXT,
    "lastCommitSha" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "repositories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "environments" (
    "id" SERIAL NOT NULL,
    "flagsmithEnvId" INTEGER NOT NULL,
    "flagsmithProjectId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "environments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "feature_flags" (
    "id" SERIAL NOT NULL,
    "flagsmithFeatureId" INTEGER NOT NULL,
    "flagsmithProjectId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "type" TEXT NOT NULL DEFAULT 'STANDARD',
    "defaultEnabled" BOOLEAN NOT NULL DEFAULT false,
    "initialValue" TEXT,
    "isArchived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "feature_flags_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workflows" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" "WorkflowStatus" NOT NULL DEFAULT 'ACTIVE',
    "branch" TEXT NOT NULL,
    "repositoryId" INTEGER NOT NULL,
    "flagsmithProjectId" INTEGER,
    "flagsmithEnvironmentId" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "workflows_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workflow_snapshots" (
    "id" TEXT NOT NULL,
    "workflowId" TEXT NOT NULL,
    "repositoryId" INTEGER NOT NULL,
    "environmentId" INTEGER,
    "flagsmithEnvId" INTEGER NOT NULL,
    "branch" TEXT NOT NULL,
    "commitSha" TEXT NOT NULL,
    "status" "WorkflowStatus" NOT NULL DEFAULT 'ACTIVE',
    "flags" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "workflow_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "webhook_deliveries" (
    "id" SERIAL NOT NULL,
    "deliveryId" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "action" TEXT,
    "repositoryId" INTEGER,
    "repositoryFullName" TEXT,
    "status" TEXT NOT NULL DEFAULT 'processed',
    "summary" TEXT,
    "payload" JSONB NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "webhook_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scans" (
    "id" TEXT NOT NULL,
    "repositoryId" INTEGER NOT NULL,
    "branch" TEXT NOT NULL,
    "commitSha" TEXT NOT NULL,
    "status" "ScanStatus" NOT NULL DEFAULT 'PENDING',
    "filesScanned" INTEGER NOT NULL DEFAULT 0,
    "filesSkipped" INTEGER NOT NULL DEFAULT 0,
    "truncated" BOOLEAN NOT NULL DEFAULT false,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "scans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scan_results" (
    "id" SERIAL NOT NULL,
    "scanId" TEXT NOT NULL,
    "featureFlagId" INTEGER,
    "flagName" TEXT NOT NULL,
    "filePath" TEXT NOT NULL,
    "lineNumber" INTEGER NOT NULL,
    "pattern" TEXT NOT NULL,
    "snippet" TEXT NOT NULL,
    "matched" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "scan_results_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dependency_edges" (
    "id" SERIAL NOT NULL,
    "scanId" TEXT NOT NULL,
    "sourceFile" TEXT NOT NULL,
    "targetFile" TEXT NOT NULL,
    "importType" TEXT NOT NULL,

    CONSTRAINT "dependency_edges_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "repositories_githubRepoId_key" ON "repositories"("githubRepoId");

-- CreateIndex
CREATE UNIQUE INDEX "repositories_fullName_key" ON "repositories"("fullName");

-- CreateIndex
CREATE UNIQUE INDEX "environments_flagsmithEnvId_key" ON "environments"("flagsmithEnvId");

-- CreateIndex
CREATE INDEX "environments_flagsmithProjectId_idx" ON "environments"("flagsmithProjectId");

-- CreateIndex
CREATE UNIQUE INDEX "feature_flags_flagsmithFeatureId_key" ON "feature_flags"("flagsmithFeatureId");

-- CreateIndex
CREATE INDEX "feature_flags_flagsmithProjectId_idx" ON "feature_flags"("flagsmithProjectId");

-- CreateIndex
CREATE UNIQUE INDEX "feature_flags_flagsmithProjectId_name_key" ON "feature_flags"("flagsmithProjectId", "name");

-- CreateIndex
CREATE INDEX "workflows_status_createdAt_idx" ON "workflows"("status", "createdAt");

-- CreateIndex
CREATE INDEX "workflows_repositoryId_createdAt_idx" ON "workflows"("repositoryId", "createdAt");

-- CreateIndex
CREATE INDEX "workflow_snapshots_workflowId_createdAt_idx" ON "workflow_snapshots"("workflowId", "createdAt");

-- CreateIndex
CREATE INDEX "workflow_snapshots_repositoryId_createdAt_idx" ON "workflow_snapshots"("repositoryId", "createdAt");

-- CreateIndex
CREATE INDEX "workflow_snapshots_status_createdAt_idx" ON "workflow_snapshots"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "webhook_deliveries_deliveryId_key" ON "webhook_deliveries"("deliveryId");

-- CreateIndex
CREATE INDEX "webhook_deliveries_event_receivedAt_idx" ON "webhook_deliveries"("event", "receivedAt");

-- CreateIndex
CREATE INDEX "scans_repositoryId_createdAt_idx" ON "scans"("repositoryId", "createdAt");

-- CreateIndex
CREATE INDEX "scan_results_scanId_flagName_idx" ON "scan_results"("scanId", "flagName");

-- CreateIndex
CREATE INDEX "scan_results_scanId_filePath_idx" ON "scan_results"("scanId", "filePath");

-- CreateIndex
CREATE INDEX "dependency_edges_scanId_sourceFile_idx" ON "dependency_edges"("scanId", "sourceFile");

-- CreateIndex
CREATE INDEX "dependency_edges_scanId_targetFile_idx" ON "dependency_edges"("scanId", "targetFile");

-- AddForeignKey
ALTER TABLE "workflows" ADD CONSTRAINT "workflows_repositoryId_fkey" FOREIGN KEY ("repositoryId") REFERENCES "repositories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_snapshots" ADD CONSTRAINT "workflow_snapshots_workflowId_fkey" FOREIGN KEY ("workflowId") REFERENCES "workflows"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_snapshots" ADD CONSTRAINT "workflow_snapshots_repositoryId_fkey" FOREIGN KEY ("repositoryId") REFERENCES "repositories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workflow_snapshots" ADD CONSTRAINT "workflow_snapshots_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES "environments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "webhook_deliveries" ADD CONSTRAINT "webhook_deliveries_repositoryId_fkey" FOREIGN KEY ("repositoryId") REFERENCES "repositories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scans" ADD CONSTRAINT "scans_repositoryId_fkey" FOREIGN KEY ("repositoryId") REFERENCES "repositories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scan_results" ADD CONSTRAINT "scan_results_scanId_fkey" FOREIGN KEY ("scanId") REFERENCES "scans"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "scan_results" ADD CONSTRAINT "scan_results_featureFlagId_fkey" FOREIGN KEY ("featureFlagId") REFERENCES "feature_flags"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dependency_edges" ADD CONSTRAINT "dependency_edges_scanId_fkey" FOREIGN KEY ("scanId") REFERENCES "scans"("id") ON DELETE CASCADE ON UPDATE CASCADE;

