-- CreateEnum
CREATE TYPE "ProposalStatus" AS ENUM (
  'DRAFT',
  'NEEDS_REVIEW',
  'NEEDS_MANUAL_REVIEW',
  'APPROVED',
  'REJECTED',
  'PR_OPENED',
  'FAILED',
  'STALE'
);

-- CreateEnum
CREATE TYPE "ScanJobStatus" AS ENUM ('PENDING', 'RUNNING', 'DONE', 'FAILED');

-- AlterTable
ALTER TABLE "scans"
  ADD COLUMN "skippedBreakdown" JSONB,
  ADD COLUMN "flagsmithStatus" TEXT NOT NULL DEFAULT 'not_connected',
  ADD COLUMN "dynamicWarnings" JSONB,
  ADD COLUMN "unusedFlags" JSONB,
  ADD COLUMN "staleCandidates" JSONB;

-- CreateTable
CREATE TABLE "flag_cleanup_proposals" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "repositoryId" INTEGER NOT NULL,
  "scanId" TEXT NOT NULL,
  "flagName" TEXT NOT NULL,
  "branchBase" TEXT NOT NULL,
  "baseCommitSha" TEXT NOT NULL,
  "status" "ProposalStatus" NOT NULL DEFAULT 'DRAFT',
  "confidence" TEXT NOT NULL,
  "summary" TEXT NOT NULL,
  "riskNotes" JSONB NOT NULL,
  "edits" JSONB NOT NULL,
  "diff" TEXT NOT NULL,
  "testResults" JSONB,
  "approvedByUserId" TEXT,
  "approvedAt" TIMESTAMP(3),
  "prUrl" TEXT,
  "prNumber" INTEGER,
  "error" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "flag_cleanup_proposals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "scan_jobs" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "repositoryId" INTEGER NOT NULL,
  "owner" TEXT NOT NULL,
  "repo" TEXT NOT NULL,
  "branch" TEXT NOT NULL,
  "commitSha" TEXT NOT NULL,
  "status" "ScanJobStatus" NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "lastError" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "scan_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "flag_cleanup_proposals_userId_repositoryId_flagName_baseCommitSha_key"
  ON "flag_cleanup_proposals"("userId", "repositoryId", "flagName", "baseCommitSha");

-- CreateIndex
CREATE INDEX "flag_cleanup_proposals_userId_createdAt_idx"
  ON "flag_cleanup_proposals"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "scan_jobs_status_createdAt_idx"
  ON "scan_jobs"("status", "createdAt");

-- AddForeignKey
ALTER TABLE "flag_cleanup_proposals"
  ADD CONSTRAINT "flag_cleanup_proposals_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "flag_cleanup_proposals"
  ADD CONSTRAINT "flag_cleanup_proposals_repositoryId_fkey"
  FOREIGN KEY ("repositoryId") REFERENCES "repositories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "flag_cleanup_proposals"
  ADD CONSTRAINT "flag_cleanup_proposals_scanId_fkey"
  FOREIGN KEY ("scanId") REFERENCES "scans"("id") ON DELETE CASCADE ON UPDATE CASCADE;
