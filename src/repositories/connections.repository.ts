import type {
  FlagsmithConnection,
  GitHubConnection,
  PrismaClient,
} from "@prisma/client";
import { getPrismaClient } from "../config/database.js";
import { decryptSecret, encryptSecret } from "../utils/crypto.js";

export interface GitHubConnectionStatusDto {
  connected: boolean;
  installationId: number | null;
  githubLogin: string | null;
  avatarUrl: string | null;
  scope: string | null;
  status: string;
  lastSyncedAt: string | null;
}

export interface FlagsmithConnectionStatusDto {
  connected: boolean;
  apiUrl: string | null;
  projectId: number | null;
  projectName: string | null;
  status: string;
  lastSyncedAt: string | null;
}

export interface DecryptedGitHubConnection {
  record: GitHubConnection;
  installationId: number | null;
  accessToken: string | null;
  refreshToken: string | null;
}

export interface DecryptedFlagsmithConnection {
  record: FlagsmithConnection;
  apiToken: string;
}

export interface ConnectionsRepository {
  upsertGitHubConnection(input: {
    userId: string;
    installationId?: number | null;
    githubUserId?: number | null;
    githubLogin: string;
    avatarUrl?: string | null;
    accessToken?: string | null;
    refreshToken?: string | null;
    tokenExpiresAt?: Date | null;
    scope?: string | null;
  }): Promise<GitHubConnectionStatusDto>;
  getGitHubConnection(userId: string): Promise<DecryptedGitHubConnection | null>;
  getGitHubStatus(userId: string): Promise<GitHubConnectionStatusDto>;
  touchGitHubSync(userId: string): Promise<void>;
  deleteGitHubConnection(userId: string): Promise<void>;
  findUserIdsByGitHubInstallation(
    installationId?: number | null,
    ownerLogin?: string
  ): Promise<string[]>;

  upsertFlagsmithConnection(input: {
    userId: string;
    apiUrl: string;
    apiToken: string;
    projectId: number;
    projectName?: string | null;
  }): Promise<FlagsmithConnectionStatusDto>;
  getFlagsmithConnection(
    userId: string
  ): Promise<DecryptedFlagsmithConnection | null>;
  getFlagsmithStatus(userId: string): Promise<FlagsmithConnectionStatusDto>;
  touchFlagsmithSync(userId: string): Promise<void>;
  deleteFlagsmithConnection(userId: string): Promise<void>;
}

function toGitHubStatus(
  record: GitHubConnection | null
): GitHubConnectionStatusDto {
  if (!record) {
    return {
      connected: false,
      installationId: null,
      githubLogin: null,
      avatarUrl: null,
      scope: null,
      status: "DISCONNECTED",
      lastSyncedAt: null,
    };
  }
  return {
    connected: record.status === "CONNECTED",
    installationId: record.installationId ?? null,
    githubLogin: record.githubLogin,
    avatarUrl: record.avatarUrl,
    scope: record.scope,
    status: record.status,
    lastSyncedAt: record.lastSyncedAt ? record.lastSyncedAt.toISOString() : null,
  };
}

function toFlagsmithStatus(
  record: FlagsmithConnection | null
): FlagsmithConnectionStatusDto {
  if (!record) {
    return {
      connected: false,
      apiUrl: null,
      projectId: null,
      projectName: null,
      status: "DISCONNECTED",
      lastSyncedAt: null,
    };
  }
  return {
    connected: record.status === "CONNECTED",
    apiUrl: record.apiUrl,
    projectId: record.projectId,
    projectName: record.projectName,
    status: record.status,
    lastSyncedAt: record.lastSyncedAt ? record.lastSyncedAt.toISOString() : null,
  };
}

export function createConnectionsRepository(
  prisma: PrismaClient = getPrismaClient()
): ConnectionsRepository {
  return {
    async upsertGitHubConnection(input) {
      const encryptedAccessToken = input.accessToken
        ? encryptSecret(input.accessToken)
        : null;
      const encryptedRefreshToken = input.refreshToken
        ? encryptSecret(input.refreshToken)
        : null;
      const now = new Date();

      const record = await prisma.gitHubConnection.upsert({
        where: { userId: input.userId },
        update: {
          installationId: input.installationId ?? null,
          githubUserId: input.githubUserId ?? null,
          githubLogin: input.githubLogin,
          avatarUrl: input.avatarUrl ?? null,
          encryptedAccessToken,
          encryptedRefreshToken,
          tokenExpiresAt: input.tokenExpiresAt ?? null,
          scope: input.scope ?? null,
          status: "CONNECTED",
          lastSyncedAt: now,
        },
        create: {
          userId: input.userId,
          installationId: input.installationId ?? null,
          githubUserId: input.githubUserId ?? null,
          githubLogin: input.githubLogin,
          avatarUrl: input.avatarUrl ?? null,
          encryptedAccessToken,
          encryptedRefreshToken,
          tokenExpiresAt: input.tokenExpiresAt ?? null,
          scope: input.scope ?? null,
          status: "CONNECTED",
          lastSyncedAt: now,
        },
      });
      return toGitHubStatus(record);
    },

    async getGitHubConnection(userId) {
      const record = await prisma.gitHubConnection.findUnique({
        where: { userId },
      });
      if (!record) return null;
      return {
        record,
        installationId: record.installationId ?? null,
        accessToken: record.encryptedAccessToken
          ? decryptSecret(record.encryptedAccessToken)
          : null,
        refreshToken: record.encryptedRefreshToken
          ? decryptSecret(record.encryptedRefreshToken)
          : null,
      };
    },

    async getGitHubStatus(userId) {
      const record = await prisma.gitHubConnection.findUnique({
        where: { userId },
      });
      return toGitHubStatus(record);
    },

    async touchGitHubSync(userId) {
      await prisma.gitHubConnection
        .updateMany({
          where: { userId },
          data: { lastSyncedAt: new Date(), status: "CONNECTED" },
        })
        .catch(() => {});
    },

    async deleteGitHubConnection(userId) {
      await prisma.gitHubConnection.deleteMany({ where: { userId } });
    },

    async upsertFlagsmithConnection(input) {
      const encryptedApiToken = encryptSecret(input.apiToken);
      const now = new Date();

      const record = await prisma.flagsmithConnection.upsert({
        where: { userId: input.userId },
        update: {
          apiUrl: input.apiUrl,
          encryptedApiToken,
          projectId: input.projectId,
          projectName: input.projectName ?? null,
          status: "CONNECTED",
          lastSyncedAt: now,
        },
        create: {
          userId: input.userId,
          apiUrl: input.apiUrl,
          encryptedApiToken,
          projectId: input.projectId,
          projectName: input.projectName ?? null,
          status: "CONNECTED",
          lastSyncedAt: now,
        },
      });
      return toFlagsmithStatus(record);
    },

    async getFlagsmithConnection(userId) {
      const record = await prisma.flagsmithConnection.findUnique({
        where: { userId },
      });
      if (!record) return null;
      return {
        record,
        apiToken: decryptSecret(record.encryptedApiToken),
      };
    },

    async getFlagsmithStatus(userId) {
      const record = await prisma.flagsmithConnection.findUnique({
        where: { userId },
      });
      return toFlagsmithStatus(record);
    },

    async touchFlagsmithSync(userId) {
      await prisma.flagsmithConnection
        .updateMany({
          where: { userId },
          data: { lastSyncedAt: new Date(), status: "CONNECTED" },
        })
        .catch(() => {});
    },

    async deleteFlagsmithConnection(userId) {
      await prisma.flagsmithConnection.deleteMany({ where: { userId } });
    },

    async findUserIdsByGitHubInstallation(installationId, ownerLogin) {
      if (installationId && Number.isInteger(installationId) && installationId > 0) {
        const rows = await prisma.gitHubConnection.findMany({
          where: { installationId, status: "CONNECTED" },
          select: { userId: true },
        });
        if (rows.length > 0) {
          return rows.map((r) => r.userId);
        }
      }
      if (ownerLogin) {
        const rows = await prisma.gitHubConnection.findMany({
          where: { githubLogin: ownerLogin, status: "CONNECTED" },
          select: { userId: true },
        });
        return rows.map((r) => r.userId);
      }
      return [];
    },
  };
}
