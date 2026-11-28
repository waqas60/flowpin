import type { AuthRepository } from "../repositories/auth.repository.js";
import {
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  verifyPassword,
} from "../utils/crypto.js";
import { ConflictError, UnauthorizedError } from "../utils/errors.js";

export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
}

export interface AuthResult {
  user: AuthenticatedUser;
  sessionToken: string;
  expiresAt: Date;
}

export interface AuthService {
  register(input: {
    email: string;
    name: string;
    password: string;
  }): Promise<AuthResult>;
  login(input: { email: string; password: string }): Promise<AuthResult>;
  logout(sessionToken: string | undefined): Promise<void>;
  authenticateSession(
    sessionToken: string | undefined
  ): Promise<AuthenticatedUser | null>;
}

const DEFAULT_SESSION_TTL_HOURS = 24 * 7;

export function createAuthService({
  authRepository,
  sessionTtlHours = DEFAULT_SESSION_TTL_HOURS,
}: {
  authRepository: AuthRepository;
  sessionTtlHours?: number;
}): AuthService {
  async function issueSession(user: {
    id: string;
    email: string;
    name: string;
  }): Promise<AuthResult> {
    const sessionToken = generateSessionToken();
    const tokenHash = hashSessionToken(sessionToken);
    const expiresAt = new Date(Date.now() + sessionTtlHours * 3600 * 1000);

    await authRepository.createSession({
      userId: user.id,
      tokenHash,
      expiresAt,
    });

    return {
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
      },
      sessionToken,
      expiresAt,
    };
  }

  return {
    async register(input) {
      const normalizedEmail = input.email.trim().toLowerCase();
      const existing = await authRepository.findUserByEmail(normalizedEmail);
      if (existing) {
        throw new ConflictError(
          "An account with this email already exists",
          "EMAIL_ALREADY_EXISTS"
        );
      }

      const passwordHash = await hashPassword(input.password);
      const user = await authRepository.createUser({
        email: normalizedEmail,
        name: input.name.trim(),
        passwordHash,
      });

      return issueSession(user);
    },

    async login(input) {
      const normalizedEmail = input.email.trim().toLowerCase();
      const user = await authRepository.findUserByEmail(normalizedEmail);
      if (!user) {
        throw new UnauthorizedError(
          "Invalid email or password",
          "INVALID_CREDENTIALS"
        );
      }

      const valid = await verifyPassword(input.password, user.passwordHash);
      if (!valid) {
        throw new UnauthorizedError(
          "Invalid email or password",
          "INVALID_CREDENTIALS"
        );
      }

      return issueSession(user);
    },

    async logout(sessionToken) {
      if (!sessionToken) {
        return;
      }
      await authRepository.deleteSessionByTokenHash(
        hashSessionToken(sessionToken)
      );
    },

    async authenticateSession(sessionToken) {
      if (!sessionToken) {
        return null;
      }

      const tokenHash = hashSessionToken(sessionToken);
      const session = await authRepository.findSessionByTokenHash(tokenHash);
      if (!session) {
        return null;
      }

      if (session.expiresAt.getTime() <= Date.now()) {
        await authRepository.deleteSessionByTokenHash(tokenHash).catch(() => {});
        return null;
      }

      return {
        id: session.user.id,
        email: session.user.email,
        name: session.user.name,
      };
    },
  };
}
