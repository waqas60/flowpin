import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import type { Express } from "express";
import type { AuthenticatedUser, AuthService } from "../../src/services/auth.service.js";

export const TEST_AUTH_COOKIE = "flowpin_session=test-session-token";
export const TEST_AUTH_HEADERS: Record<string, string> = {
  cookie: TEST_AUTH_COOKIE,
  "x-flowpin-csrf": "1",
};

export function createTestAuthService(
  user: AuthenticatedUser = {
    id: "test-user-1",
    githubId: 10001,
    githubUsername: "test-user",
    githubDisplayName: "Test User",
    githubAvatarUrl: null,
    email: "test@flowpin.dev",
    onboardingCompleted: true,
  }
): AuthService {
  return {
    startGitHubOAuth() {
      return {
        authorizationUrl: "https://github.com/login/oauth/authorize?state=test",
        stateCookiePayload: JSON.stringify({ state: "test", verifier: "v", issuedAt: Date.now() }),
        frontendUrl: "http://localhost:5173",
      };
    },
    async completeGitHubOAuth() {
      return {
        user,
        sessionToken: "test-session-token",
        expiresAt: new Date(Date.now() + 3600_000),
        frontendUrl: "http://localhost:5173",
      };
    },
    async logout() {},
    async authenticateSession(token) {
      return token === "test-session-token" ? user : null;
    },
    async completeOnboarding() {
      return { ...user, onboardingCompleted: true };
    },
  };
}

export interface DispatchedResponse<T = Record<string, unknown>> {
  status: number;
  headers: Record<string, string | number | string[]>;
  body: T;
}

export function dispatchRequest<T = Record<string, unknown>>(
  app: Express,
  {
    method = "GET",
    url = "/",
    body,
    headers: customHeaders = {},
  }: {
    method?: string;
    url?: string;
    body?: unknown;
    headers?: Record<string, string>;
  } = {}
): Promise<DispatchedResponse<T>> {
  return new Promise((resolve, reject) => {
    const socket = new EventEmitter() as EventEmitter & {
      remoteAddress: string;
      destroy: () => void;
    };
    socket.remoteAddress = "127.0.0.1";
    socket.destroy = () => {};

    const req = new PassThrough() as PassThrough & {
      method: string;
      url: string;
      originalUrl: string;
      headers: Record<string, string>;
      socket: unknown;
      connection: unknown;
      res: unknown;
      _destroy: (err: Error | null, cb: (err?: Error | null) => void) => void;
    };

    req.method = method;
    req.url = url;
    req.originalUrl = url;
    req.headers = { host: "localhost", ...customHeaders };
    req.socket = socket;
    req.connection = socket;
    req._destroy = (err, cb) => cb(err);

    const responseHeaders: Record<string, string | number | string[]> = {};
    const chunks: Buffer[] = [];
    const res = new EventEmitter() as EventEmitter & {
      statusCode: number;
      headersSent: boolean;
      locals: Record<string, unknown>;
      setHeader: (name: string, value: string | number | string[]) => void;
      getHeader: (name: string) => string | number | string[] | undefined;
      removeHeader: (name: string) => void;
      writeHead: (
        statusCode: number,
        statusHeaders?: Record<string, string | number | string[]>
      ) => void;
      write: (chunk?: Buffer | string) => boolean;
      end: (chunk?: Buffer | string) => void;
    };
    req.res = res;

    res.statusCode = 200;
    res.headersSent = false;
    res.locals = {};
    res.setHeader = (name, value) => {
      responseHeaders[name.toLowerCase()] = value;
    };
    res.getHeader = (name) => responseHeaders[name.toLowerCase()];
    res.removeHeader = (name) => {
      delete responseHeaders[name.toLowerCase()];
    };
    res.writeHead = (statusCode, statusHeaders) => {
      res.statusCode = statusCode;
      if (statusHeaders) {
        for (const [k, v] of Object.entries(statusHeaders)) {
          res.setHeader(k, v);
        }
      }
      res.headersSent = true;
    };
    res.write = (chunk) => {
      if (chunk) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      return true;
    };
    res.end = (chunk) => {
      if (chunk) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      res.headersSent = true;
      const rawBody = Buffer.concat(chunks).toString("utf8");
      let parsedBody: unknown = null;
      if (rawBody) {
        try {
          parsedBody = JSON.parse(rawBody);
        } catch {
          parsedBody = rawBody;
        }
      }
      resolve({
        status: res.statusCode,
        headers: responseHeaders,
        body: parsedBody as T,
      });
    };

    if (body !== undefined) {
      const payload = typeof body === "string" ? body : JSON.stringify(body);
      req.headers["content-type"] = "application/json";
      req.headers["content-length"] = String(Buffer.byteLength(payload));
      req.end(payload);
    } else {
      req.end();
    }

    const appWithHandle = app as unknown as {
      handle: (
        req: unknown,
        res: unknown,
        done: (err?: unknown) => void
      ) => void;
    };

    appWithHandle.handle(req, res, (err) => {
      if (err) reject(err);
    });
  });
}
