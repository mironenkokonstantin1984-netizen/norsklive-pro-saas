import {
  CoachRequestSchema,
  CoachResponseSchema,
  filterFeedbackErrorsByLearnerText,
  type CoachFeedback,
  type CoachResponse
} from './schemas';
import { buildGeminiCoachPayload } from './prompts/coach';
import {
  isNonRetriableGeminiError,
  isTimeoutOrAbortError,
  resolveGeminiModelChain
} from './geminiModelFallback';
import {
  generateStrategicRAndDFallback,
  findScenario,
  type FallbackInput
} from './fallback';
import {
  createRateLimiter,
  type RateLimitCheckFn,
  type RateLimitOptions
} from './rateLimit';
import { getSessionUser, isAuthEnabled } from './auth';
import { checkAiQuota, countAiCall, type QuotaCheckResult } from './quota';
import {
  appendTurns,
  getOrCreateSession,
  type PracticeSessionRow,
  type SessionParams,
  type TurnInsertInput
} from './sessions';

const MAX_BODY_BYTES = 16 * 1024;
const DEFAULT_GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';

/** Validates an optional Gemini REST base URL against an explicit HTTPS Google allowlist. */
export function resolveGeminiBaseUrl(rawOverride?: string): string {
  const candidate = rawOverride?.trim();
  if (!candidate) {
    return DEFAULT_GEMINI_BASE_URL;
  }
  const parsed = new URL(candidate);
  const host = parsed.hostname.toLowerCase();
  const isAllowedHost =
    host === 'generativelanguage.googleapis.com' ||
    host === 'aiplatform.googleapis.com' ||
    host.endsWith('.googleapis.com');
  if (parsed.protocol !== 'https:' || !isAllowedHost || parsed.search || parsed.hash) {
    throw new Error('gemini_invalid_base_url');
  }
  return candidate.replace(/\/+$/, '');
}

function extractGeminiReplyText(data: {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string; thought?: boolean }>;
    };
  }>;
}): string {
  const parts = data?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return '';
  return parts
    .filter((part) => !part?.thought && typeof part?.text === 'string')
    .map((part) => part.text as string)
    .join('');
}

export interface CoachHandlerDeps {
  fetchImpl?: typeof globalThis.fetch;
  fallbackImpl?: (input: FallbackInput) => CoachResponse;
  rateLimit?: RateLimitCheckFn | RateLimitOptions;
  getUser?: () => Promise<{ id: string } | null>;
  authEnabled?: () => boolean;
  quota?: (userId: string) => Promise<QuotaCheckResult>;
  countCall?: (userId: string) => Promise<void>;
  /** Overrides `COACH_ALLOW_FALLBACK` (dev and tests only). */
  allowFallback?: () => boolean;
  getOrCreateSession?: (
    userId: string,
    params: SessionParams
  ) => Promise<PracticeSessionRow>;
  appendTurns?: (
    sessionId: string,
    userId: string,
    turns: TurnInsertInput[]
  ) => Promise<void>;
}

/** Short, non-sensitive reason code for server logs (never contains the key or learner text). */
function failureReasonOf(err: unknown): string {
  if (err instanceof Error) {
    if (err.name === 'TimeoutError' || err.message.toLowerCase().includes('timeout')) {
      return 'gemini_timeout';
    }
    if (err.message.startsWith('gemini_')) {
      return err.message;
    }
    if (err.name === 'SyntaxError' || err.name === 'ZodError') {
      return 'invalid_model_output';
    }
  }
  return 'gemini_request_failed';
}

export function createCoachHandler(
  deps: CoachHandlerDeps = {}
): (req: Request) => Promise<Response> {
  const checkRateLimit: RateLimitCheckFn =
    typeof deps.rateLimit === 'function'
      ? deps.rateLimit
      : createRateLimiter(deps.rateLimit);

  const checkAuthEnabled: () => boolean = deps.authEnabled ?? isAuthEnabled;

  const resolveUser: () => Promise<{ id: string } | null> =
    deps.getUser ?? getSessionUser;

  const checkQuota: (userId: string) => Promise<QuotaCheckResult> =
    deps.quota ?? ((userId: string) => checkAiQuota(userId));

  const recordAiCall: (userId: string) => Promise<void> =
    deps.countCall ?? ((userId: string) => countAiCall(userId));

  const fallbackAllowed: () => boolean =
    deps.allowFallback ?? (() => process.env.COACH_ALLOW_FALLBACK === 'true');

  const resolveSession: (
    userId: string,
    params: SessionParams
  ) => Promise<PracticeSessionRow> =
    deps.getOrCreateSession ?? ((userId, params) => getOrCreateSession(userId, params));

  const persistSessionTurns: (
    sessionId: string,
    userId: string,
    turns: TurnInsertInput[]
  ) => Promise<void> =
    deps.appendTurns ??
    ((sessionId, userId, turns) => appendTurns(sessionId, userId, turns));

  const inFlightByUser = new Map<string, number>();

  return async (req: Request): Promise<Response> => {
    try {
      let authedUser: { id: string } | null = null;
      if (checkAuthEnabled()) {
        authedUser = await resolveUser();
        if (!authedUser) {
          return Response.json({ error: 'auth_required' }, { status: 401 });
        }
      }

      if (!checkRateLimit(req)) {
        return Response.json(
          { error: 'Too many requests, please try again later.' },
          { status: 429 }
        );
      }

      const contentLengthHeader = req.headers.get('content-length');
      if (contentLengthHeader && Number(contentLengthHeader) > MAX_BODY_BYTES) {
        return Response.json({ error: 'Payload too large' }, { status: 413 });
      }

      const rawBody = await req.text();
      if (Buffer.byteLength(rawBody, 'utf8') > MAX_BODY_BYTES) {
        return Response.json({ error: 'Payload too large' }, { status: 413 });
      }

      let jsonBody: unknown;
      try {
        jsonBody = rawBody.length > 0 ? JSON.parse(rawBody) : {};
      } catch {
        return Response.json({ error: 'Invalid request payload' }, { status: 400 });
      }

      const parsed = CoachRequestSchema.safeParse(jsonBody);
      if (!parsed.success) {
        return Response.json(
          {
            error: 'Invalid request payload',
            issues: parsed.error.issues
          },
          { status: 400 }
        );
      }

      let reservedSlot = false;
      if (authedUser) {
        const quotaResult = await checkQuota(authedUser.id);
        const currentInFlight = inFlightByUser.get(authedUser.id) ?? 0;
        if (!quotaResult.allowed || quotaResult.used + currentInFlight >= quotaResult.limit) {
          return Response.json(
            {
              error: 'quota_exceeded',
              limit: quotaResult.limit,
              plan: quotaResult.plan
            },
            { status: 402 }
          );
        }
        inFlightByUser.set(authedUser.id, currentInFlight + 1);
        reservedSlot = true;
      }

      const releaseSlot = () => {
        if (!reservedSlot || !authedUser) return;
        reservedSlot = false;
        const remaining = (inFlightByUser.get(authedUser.id) ?? 1) - 1;
        if (remaining <= 0) {
          inFlightByUser.delete(authedUser.id);
        } else {
          inFlightByUser.set(authedUser.id, remaining);
        }
      };

      const {
        module,
        scenarioId,
        level,
        part,
        l1,
        persona,
        userText,
        history,
        usedWords,
        customScenario
      } = parsed.data;

      const persistReply = async (reply: CoachResponse) => {
        if (!authedUser) return;
        try {
          const session = await resolveSession(authedUser.id, {
            module,
            scenarioId,
            level
          });
          await persistSessionTurns(session.id, authedUser.id, [
            { role: 'user', text: userText },
            {
              role: 'ai',
              text: reply.reply_norsk,
              correction_json: reply.feedback ?? reply.correction
            }
          ]);
        } catch {
          console.error('Failed to persist practice session turns.');
        }
      };

      try {
        const scenario = findScenario(module, scenarioId, customScenario);
        const apiKey = process.env.GEMINI_API_KEY;
        const models = resolveGeminiModelChain();

        let failureReason = 'no_api_key';

        if (apiKey && apiKey.trim().length > 0) {
          failureReason = 'no_attempt';
          const payload = buildGeminiCoachPayload({
            scenario,
            level,
            l1,
            persona,
            userText,
            history,
            usedWords,
            part: part || scenario.part,
            scenarioText: scenario.sourceText
          });

          let baseUrl = DEFAULT_GEMINI_BASE_URL;
          try {
            baseUrl = resolveGeminiBaseUrl(process.env.GEMINI_API_BASE_URL);
          } catch (err) {
            failureReason = failureReasonOf(err);
            baseUrl = '';
          }

          if (baseUrl) {
            const fetchFn = deps.fetchImpl || globalThis.fetch;
            const overallDeadline = Date.now() + 28_000;

            modelLoop: for (let i = 0; i < models.length; i++) {
              const modelName = models[i];
              const isLastModel = i === models.length - 1;
              const perModelCapMs =
                models.length > 1 && !isLastModel
                  ? 12_000
                  : isLastModel && models.length > 1
                    ? 15_000
                    : 20_000;
              const maxAttempts = isLastModel ? 2 : 1;
              const url = `${baseUrl}/models/${encodeURIComponent(modelName)}:generateContent`;

              for (let attempt = 1; attempt <= maxAttempts; attempt++) {
                const remainingMs = overallDeadline - Date.now();
                if (remainingMs <= 1000) {
                  break modelLoop;
                }
                const timeoutMs = Math.min(perModelCapMs, remainingMs);
                try {
                  const response = await fetchFn(url, {
                    method: 'POST',
                    headers: {
                      'Content-Type': 'application/json',
                      'x-goog-api-key': apiKey.trim()
                    },
                    body: JSON.stringify(payload),
                    signal: AbortSignal.timeout(timeoutMs)
                  });

                  if (!response.ok) {
                    throw new Error(`gemini_http_${response.status}`);
                  }

                  const data = (await response.json()) as {
                    candidates?: Array<{
                      content?: {
                        parts?: Array<{ text?: string; thought?: boolean }>;
                      };
                    }>;
                  };
                  const rawJson = extractGeminiReplyText(data);
                  if (!rawJson) {
                    throw new Error('gemini_empty_response');
                  }

                  const parsedOutput = JSON.parse(rawJson);

                  // Drop errors whose quote is not in the learner's text (normalized comparison)
                  if (
                    parsedOutput &&
                    typeof parsedOutput === 'object' &&
                    'feedback' in parsedOutput &&
                    parsedOutput.feedback &&
                    typeof parsedOutput.feedback === 'object'
                  ) {
                    parsedOutput.feedback = filterFeedbackErrorsByLearnerText(
                      parsedOutput.feedback as CoachFeedback,
                      userText
                    );
                  }

                  const validated = CoachResponseSchema.parse(parsedOutput);
                  if (authedUser) {
                    await recordAiCall(authedUser.id);
                  }
                  await persistReply(validated);
                  return Response.json(validated, { status: 200 });
                } catch (err) {
                  failureReason = failureReasonOf(err);
                  if (isNonRetriableGeminiError(err)) {
                    break modelLoop;
                  }
                  if (!isLastModel) {
                    // Reason code and model IDs only: never log keys, URLs or learner text.
                    console.warn(
                      `coach_model_fallback from=${modelName} to=${models[i + 1]} reason=${failureReason}`
                    );
                    break;
                  }
                  const isTimeout = isTimeoutOrAbortError(err);
                  const isHttpError =
                    err instanceof Error && err.message.startsWith('gemini_http_');
                  if (
                    isTimeout ||
                    isHttpError ||
                    attempt >= maxAttempts ||
                    Date.now() >= overallDeadline - 2000
                  ) {
                    break modelLoop;
                  }
                  // Otherwise (e.g. JSON parse, schema validation, or empty response), retry once
                }
              }
            }
          }
        }

        // Never show canned text as if the AI had answered. The fallback exists only for local
        // development and tests, behind COACH_ALLOW_FALLBACK=true, and is marked as an example.
        if (!fallbackAllowed()) {
          // Reason code only: never log the key, the request URL or the learner's text.
          console.error(`coach_unavailable reason=${failureReason}`);
          return Response.json({ error: 'coach_unavailable' }, { status: 503 });
        }

        const fallbackFn = deps.fallbackImpl || generateStrategicRAndDFallback;
        const fallbackResult = fallbackFn({
          userText,
          module,
          scenarioId,
          level,
          part: part || scenario.part,
          scenarioText: scenario.sourceText,
          l1,
          persona,
          usedWords,
          customScenario
        });
        const validatedFallback = CoachResponseSchema.parse({
          ...fallbackResult,
          source: 'fallback'
        });
        return Response.json(validatedFallback, { status: 200 });
      } finally {
        releaseSlot();
      }
    } catch {
      return Response.json({ error: 'Internal error' }, { status: 500 });
    }
  };
}
