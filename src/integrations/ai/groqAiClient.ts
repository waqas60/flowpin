import Groq from "groq-sdk";
import { getAiConfig, type AiConfig } from "../../config/env.js";
import { AppError } from "../../utils/errors.js";
import type { AiClient } from "./ai.types.js";

export class AiProviderError extends AppError {
  constructor(message: string, statusCode = 502, code = "AI_PROVIDER_ERROR") {
    super(message, statusCode, code);
  }
}

export function stripMarkdownJsonFences(rawText: string): string {
  const trimmed = rawText.trim();
  const match = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return match ? (match[1] ?? "").trim() : trimmed;
}

const MAX_RETRIES = 2;
const MAX_RETRY_AFTER_MS = 10_000;

function isRetryableStatus(status: number | undefined): boolean {
  return status === 429 || (status !== undefined && status >= 500);
}

function parseRetryAfterMs(error: unknown, attempt: number): number {
  const errObj = error as {
    status?: number;
    headers?: Headers | Record<string, string | undefined>;
  };
  let retryAfter: string | null | undefined;
  if (errObj?.headers instanceof Headers) {
    retryAfter = errObj.headers.get("retry-after");
  } else if (errObj?.headers && typeof errObj.headers === "object") {
    retryAfter = errObj.headers["retry-after"];
  }
  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds) && seconds >= 0) {
      return Math.min(seconds * 1000, MAX_RETRY_AFTER_MS);
    }
  }
  return 500 * 2 ** attempt;
}

export function createGroqAiClient({
  config = null,
  sleepFn = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)),
}: {
  config?: AiConfig | null;
  sleepFn?: (ms: number) => Promise<void>;
} = {}): AiClient {
  return {
    async proposeFlagRemoval({ systemPrompt, userPrompt }) {
      const resolved = config ?? getAiConfig();
      const client = new Groq({
        apiKey: resolved.apiKey,
        timeout: resolved.timeoutMs,
        maxRetries: 0,
      });

      if (process.env.GROQ_VERIFY_MODEL !== "false") {
        try {
          const models = await client.models.list();
          const ids = (models.data ?? []).map((model) => model.id).filter(Boolean);
          if (!ids.includes(resolved.model)) {
            const available = ids.slice(0, 3).join(", ") || "none returned";
            throw new AiProviderError(
              `AI_MODEL "${resolved.model}" was not found. Set AI_MODEL to a listed Groq model. Available model ids: ${available}`,
              400,
              "AI_MODEL_NOT_FOUND"
            );
          }
        } catch (error) {
          if (error instanceof AiProviderError) throw error;
        }
      }

      let lastError: unknown;
      let jsonFormatDisabled = false;
      for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
        try {
          const request: Parameters<typeof client.chat.completions.create>[0] = {
            model: resolved.model,
            temperature: 0.1,
            max_tokens: resolved.maxTokens,
            messages: [
              { role: "system", content: systemPrompt },
              { role: "user", content: userPrompt },
            ],
          };
          if (!jsonFormatDisabled) {
            request.response_format = { type: "json_object" };
          }
          const completion = await client.chat.completions.create(request);
          if (!("choices" in completion)) {
            throw new AiProviderError("Groq returned a streaming response unexpectedly", 502, "AI_UPSTREAM_ERROR");
          }

          const text = stripMarkdownJsonFences(completion.choices[0]?.message?.content ?? "");
          if (!text) {
            throw new AiProviderError(
              "Groq returned an empty response",
              502,
              "AI_EMPTY_RESPONSE"
            );
          }
          console.log("[flowpin] Groq call", {
            model: resolved.model,
            usage: (completion as unknown as { usage?: unknown }).usage ?? null,
          });

          return { rawText: text, model: resolved.model };
        } catch (error) {
          lastError = error;
          const status = (error as { status?: number })?.status;
          if (status === 400 && !jsonFormatDisabled) {
            jsonFormatDisabled = true;
            continue;
          }
          if (attempt < MAX_RETRIES && isRetryableStatus(status)) {
            await sleepFn(parseRetryAfterMs(error, attempt));
            continue;
          }
          if (error instanceof AiProviderError) {
            throw error;
          }
          if (status === 401) {
            throw new AiProviderError(
              "Groq API key is invalid or unauthorized",
              401,
              "AI_UNAUTHORIZED"
            );
          }
          if (status === 429) {
            throw new AiProviderError(
              "Groq API rate limit exceeded; please retry shortly",
              429,
              "AI_RATE_LIMITED"
            );
          }
          throw new AiProviderError(
            "Failed to generate proposal from Groq API",
            502,
            "AI_UPSTREAM_ERROR"
          );
        }
      }

      throw lastError instanceof Error
        ? new AiProviderError(lastError.message, 502, "AI_UPSTREAM_ERROR")
        : new AiProviderError("Failed to generate proposal", 502, "AI_UPSTREAM_ERROR");
    },
  };
}
