import type { PrismaClient, Session, User } from "@prisma/client";
import { getPrismaClient } from "../config/database.js";

export interface SessionWithUser extends Session {
  user: User;
}

export interface AuthRepository {
  createUser(input: {
    email: string;
    name: string;
    passwordHash: string;
  }): Promise<User>;
  findUserByEmail(email: string): Promise<User | null>;
  findUserById(id: string): Promise<User | null>;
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
    async createUser(input) {
      return prisma.user.create({
        data: {
          email: input.email,
          name: input.name,
          passwordHash: input.passwordHash,
        },
      });
    },

    async findUserByEmail(email) {
      return prisma.user.findUnique({ where: { email } });
    },

    async findUserById(id) {
      return prisma.user.findUnique({ where: { id } });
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
