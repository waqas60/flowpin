import {
  FlagsmithError,
  FlagsmithConfigError,
  toFlagsmithError,
} from "./flagsmith.errors.js";

const TIMEOUT_MS = 10000;

export function getConfig() {
  const baseUrl = process.env.FLAGSMITH_API_URL;
  const token = process.env.FLAGSMITH_API_TOKEN;

  const missing = [];
  if (!baseUrl) missing.push("FLAGSMITH_API_URL");
  if (!token) missing.push("FLAGSMITH_API_TOKEN");
  if (missing.length) {
    throw new FlagsmithConfigError(`Missing configuration: ${missing.join(", ")}`);
  }
  return { baseUrl: baseUrl.replace(/\/+$/, ""), token };
}

export async function flagsmithGet(path) {
  const { baseUrl, token } = getConfig();

  let response;
  try {
    response = await fetch(`${baseUrl}${path}`, {
      method: "GET",
      headers: {
        Authorization: `Api-Key ${token}`,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    if (err.name === "TimeoutError") {
      throw new FlagsmithError("Flagsmith request timed out", 504);
    }
    throw new FlagsmithError("Could not reach Flagsmith", 502);
  }

  if (!response.ok) throw toFlagsmithError(response.status);
  return response.json();
}