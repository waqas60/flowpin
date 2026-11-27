export class FlagsmithError extends Error {
  constructor(message, status) {
    super(message);
    this.name = "FlagsmithError";
    this.status = status;
  }
}

export class FlagsmithConfigError extends FlagsmithError {
  constructor(message) {
    super(message, 500);
    this.name = "FlagsmithConfigError";
  }
}

export function toFlagsmithError(status) {
  if (status === 401) return new FlagsmithError("Flagsmith authentication failed", 502);
  if (status === 403) return new FlagsmithError("Flagsmith access forbidden", 502);
  if (status === 404) return new FlagsmithError("Flagsmith resource not found", 404);
  if (status === 429) return new FlagsmithError("Flagsmith rate limit reached, try again later", 429);
  return new FlagsmithError(`Flagsmith request failed (${status})`, 502);
}