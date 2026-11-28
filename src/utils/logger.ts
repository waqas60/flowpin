const SENSITIVE_KEY_PATTERN =
  /(token|secret|password|authorization|cookie|privatekey|api[_-]?key|encryption[_-]?key)/i;

function redactValue(key: string, value: unknown): unknown {
  if (SENSITIVE_KEY_PATTERN.test(key)) {
    return "[REDACTED]";
  }
  if (Array.isArray(value)) {
    return value.map((item) =>
      item && typeof item === "object" ? redactObject(item as Record<string, unknown>) : item
    );
  }
  if (value && typeof value === "object") {
    return redactObject(value as Record<string, unknown>);
  }
  return value;
}

function redactObject(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    out[key] = redactValue(key, value);
  }
  return out;
}

export const logger = {
  info(event: string, meta?: Record<string, unknown>): void {
    const payload = {
      level: "info",
      timestamp: new Date().toISOString(),
      event,
      ...(meta ? redactObject(meta) : {}),
    };
    console.log(JSON.stringify(payload));
  },

  warn(event: string, meta?: Record<string, unknown>): void {
    const payload = {
      level: "warn",
      timestamp: new Date().toISOString(),
      event,
      ...(meta ? redactObject(meta) : {}),
    };
    console.warn(JSON.stringify(payload));
  },

  error(event: string, meta?: Record<string, unknown>): void {
    const payload = {
      level: "error",
      timestamp: new Date().toISOString(),
      event,
      ...(meta ? redactObject(meta) : {}),
    };
    console.error(JSON.stringify(payload));
  },
};
