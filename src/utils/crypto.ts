import crypto from "node:crypto";
import { promisify } from "node:util";
import { ConfigurationError } from "./errors.js";

const scryptAsync = promisify(crypto.scrypt);
const SCRYPT_KEYLEN = 64;
const AES_GCM_IV_BYTES = 12;

export function parseEncryptionKey(raw: string | undefined): Buffer {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) {
    throw new ConfigurationError(
      "Missing required environment variable: FLOWPIN_ENCRYPTION_KEY",
      "MISSING_ENCRYPTION_KEY"
    );
  }

  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, "hex");
  }

  const base64Buf = Buffer.from(trimmed, "base64");
  if (base64Buf.length === 32) {
    return base64Buf;
  }

  throw new ConfigurationError(
    "FLOWPIN_ENCRYPTION_KEY must be a 64-char hex string or 32-byte base64 key",
    "INVALID_ENCRYPTION_KEY"
  );
}

/**
 * Encrypts sensitive credential strings using AES-256-GCM authenticated encryption.
 */
export function encryptSecret(
  plaintext: string,
  env: NodeJS.ProcessEnv = process.env
): string {
  const key = parseEncryptionKey(
    env.FLOWPIN_ENCRYPTION_KEY ?? env.ENCRYPTION_KEY
  );
  const iv = crypto.randomBytes(AES_GCM_IV_BYTES);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();
  return `v1:${iv.toString("base64")}:${authTag.toString("base64")}:${encrypted.toString("base64")}`;
}

/**
 * Decrypts AES-256-GCM payloads, supporting optional FLOWPIN_ENCRYPTION_KEY_PREVIOUS rotation.
 */
export function decryptSecret(
  payload: string,
  env: NodeJS.ProcessEnv = process.env
): string {
  const parts = payload.split(":");
  if (parts.length !== 4 || parts[0] !== "v1") {
    throw new ConfigurationError(
      "Encrypted credential payload has an unsupported format",
      "INVALID_ENCRYPTED_SECRET"
    );
  }

  const [, ivB64, tagB64, dataB64] = parts;
  const iv = Buffer.from(ivB64, "base64");
  const authTag = Buffer.from(tagB64, "base64");
  const ciphertext = Buffer.from(dataB64, "base64");

  const keysToTry = [
    parseEncryptionKey(env.FLOWPIN_ENCRYPTION_KEY ?? env.ENCRYPTION_KEY),
  ];
  if (env.FLOWPIN_ENCRYPTION_KEY_PREVIOUS?.trim()) {
    keysToTry.push(parseEncryptionKey(env.FLOWPIN_ENCRYPTION_KEY_PREVIOUS));
  }

  for (const key of keysToTry) {
    try {
      const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
      decipher.setAuthTag(authTag);
      const decrypted = Buffer.concat([
        decipher.update(ciphertext),
        decipher.final(),
      ]);
      return decrypted.toString("utf8");
    } catch {
      // Try rotated previous key if configured
    }
  }

  throw new ConfigurationError(
    "Failed to decrypt stored credential",
    "DECRYPTION_FAILED"
  );
}

/**
 * Hashes user passwords using scrypt with a 16-byte random salt.
 */
export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = (await scryptAsync(password, salt, SCRYPT_KEYLEN)) as Buffer;
  return `scrypt:${salt}:${derived.toString("hex")}`;
}

export async function verifyPassword(
  password: string,
  storedHash: string
): Promise<boolean> {
  const parts = storedHash.split(":");
  if (parts.length !== 3 || parts[0] !== "scrypt") {
    return false;
  }
  const [, salt, hashHex] = parts;
  const expected = Buffer.from(hashHex, "hex");
  const derived = (await scryptAsync(password, salt, expected.length)) as Buffer;
  if (derived.length !== expected.length) {
    return false;
  }
  return crypto.timingSafeEqual(derived, expected);
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString("hex");
}

export function hashSessionToken(token: string): string {
  return crypto.createHash("sha256").update(token, "utf8").digest("hex");
}

export function generatePkcePair(): { verifier: string; challenge: string } {
  const verifier = crypto.randomBytes(32).toString("base64url");
  const challenge = crypto
    .createHash("sha256")
    .update(verifier, "utf8")
    .digest("base64url");
  return { verifier, challenge };
}
