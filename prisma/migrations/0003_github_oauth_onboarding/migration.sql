-- AlterTable: Replace email/password fields on users with GitHub OAuth identity fields
ALTER TABLE "users"
  DROP COLUMN IF EXISTS "passwordHash",
  DROP COLUMN IF EXISTS "name",
  ALTER COLUMN "email" DROP NOT NULL,
  ADD COLUMN "githubId" INTEGER,
  ADD COLUMN "githubUsername" TEXT,
  ADD COLUMN "githubDisplayName" TEXT,
  ADD COLUMN "githubAvatarUrl" TEXT,
  ADD COLUMN "onboardingCompleted" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "lastLoginAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- Clean up any legacy pre-OAuth rows that lack a GitHub ID
DELETE FROM "users" WHERE "githubId" IS NULL;

ALTER TABLE "users"
  ALTER COLUMN "githubId" SET NOT NULL,
  ALTER COLUMN "githubUsername" SET NOT NULL;

DROP INDEX IF EXISTS "users_email_key";
CREATE UNIQUE INDEX "users_githubId_key" ON "users"("githubId");
CREATE INDEX "users_githubUsername_idx" ON "users"("githubUsername");

-- AlterTable: Support GitHub App installationId on github_connections
ALTER TABLE "github_connections"
  ADD COLUMN "installationId" INTEGER,
  ALTER COLUMN "encryptedAccessToken" DROP NOT NULL;

CREATE INDEX "github_connections_installationId_idx" ON "github_connections"("installationId");
