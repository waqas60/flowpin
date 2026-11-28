import mongoose from "mongoose";
import { ConfigurationError, DatabaseError } from "../utils/errors.js";

const READY_STATE_LABELS = {
  0: "disconnected",
  1: "connected",
  2: "connecting",
  3: "disconnecting",
};

/**
 * Validates and builds MongoDB connection configuration from environment variables.
 * Never logs or returns credentials in error messages.
 */
export function getDatabaseConfig(env = process.env) {
  const uri = (env.MONGODB_URI || "").trim();
  const dbName = (env.MONGODB_DB_NAME || "").trim() || undefined;
  const isProduction = env.NODE_ENV === "production";

  if (!uri) {
    throw new ConfigurationError(
      "Missing required environment variable: MONGODB_URI",
      "MISSING_DATABASE_URI"
    );
  }

  if (!uri.startsWith("mongodb://") && !uri.startsWith("mongodb+srv://")) {
    throw new ConfigurationError(
      "Invalid environment variable: MONGODB_URI must start with mongodb:// or mongodb+srv://",
      "INVALID_DATABASE_URI"
    );
  }

  return {
    uri,
    options: {
      dbName,
      maxPoolSize: isProduction ? 20 : 10,
      serverSelectionTimeoutMS: Number(env.MONGODB_TIMEOUT_MS) || 5000,
      autoIndex: !isProduction,
    },
  };
}

/**
 * Initializes the MongoDB connection via Mongoose.
 * Throws explicitly on configuration or connection failure.
 */
export async function connectDatabase({
  env = process.env,
  mongooseInstance = mongoose,
  logger = console,
} = {}) {
  const { uri, options } = getDatabaseConfig(env);

  if (mongooseInstance.connection.readyState === 1) {
    return mongooseInstance.connection;
  }

  mongooseInstance.connection.removeAllListeners?.("error");
  mongooseInstance.connection.on?.("error", (err) => {
    logger.error("[Database] MongoDB connection error:", err?.code || err?.name || "UnknownError");
  });

  try {
    await mongooseInstance.connect(uri, options);
    return mongooseInstance.connection;
  } catch (error) {
    throw new DatabaseError(
      "Failed to connect to MongoDB database",
      "DATABASE_CONNECTION_FAILED"
    );
  }
}

/**
 * Gracefully closes the active MongoDB connection.
 */
export async function disconnectDatabase({ mongooseInstance = mongoose } = {}) {
  if (mongooseInstance.connection.readyState === 0) {
    return;
  }
  await mongooseInstance.disconnect();
}

/**
 * Returns a safe, secret-free summary of the database connection state.
 */
export function getDatabaseStatus({ mongooseInstance = mongoose } = {}) {
  const stateCode = mongooseInstance.connection.readyState ?? 0;
  return {
    connected: stateCode === 1,
    state: READY_STATE_LABELS[stateCode] ?? "unknown",
  };
}
