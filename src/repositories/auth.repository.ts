import type { PrismaClient, Session, User } from "@prisma/client";
import { getPrismaClient } from "../config/database.js";

export interface SessionWithUser extends Session {
  user: User;
}

export interface UpsertGitHubUserInput {
  githubId: number;
  githubUsername: string;
  githubDisplayName: string | null;
  githubAvatarUrl: string | null;
  email: string | null;
}

export interface AuthRepository {
  upsertGitHubUser(input: UpsertGitHubUserInput): Promise<User>;
  findUserById(id: string): Promise<User | null>;
  markOnboardingComplete(userId: string): Promise<User>;
  createSession(input: {
    userId: string;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<Session>;
  findSessionByTokenHash(tokenHash: string): Promise<SessionWithUser | null>;
  deleteSessionByTokenHash(tokenHash: string): Promise<void>;
}

export function createAuthRepository(
  prisma: PrismaClient = getPrismaClient()
): AuthRepository {
  return {
    async upsertGitHubUser(input) {
      return prisma.user.upsert({
        where: { githubId: input.githubId },
        update: {
          githubUsername: input.githubUsername,
          githubDisplayName: input.githubDisplayName,
          githubAvatarUrl: input.githubAvatarUrl,
          email: input.email,
          lastLoginAt: new Date(),
        },
        create: {
          githubId: input.githubId,
          githubUsername: input.githubUsername,
          githubDisplayName: input.githubDisplayName,
          githubAvatarUrl: input.githubAvatarUrl,
          email: input.email,
          onboardingCompleted: false,
          lastLoginAt: new Date(),
        },
      });
    },

    async findUserById(id) {
      return prisma.user.findUnique({ where: { id } });
    },

    async markOnboardingComplete(userId) {
      return prisma.user.update({
        where: { id: userId },
        data: { onboardingCompleted: true },
      });
    },

    async createSession(input) {
      return prisma.session.create({
        data: {
          userId: input.userId,
          tokenHash: input.tokenHash,
          expiresAt: input.expiresAt,
        },
      });
    },

    async findSessionByTokenHash(tokenHash) {
      return prisma.session.findUnique({
        where: { tokenHash },
        include: { user: true },
      });
    },

    async deleteSessionByTokenHash(tokenHash) {
      await prisma.session.deleteMany({ where: { tokenHash } });
    },
  };
}
