import { z } from 'zod';
import { getSessionUser, isAuthEnabled } from '../auth';
import { findScenario } from '../fallback';
import { checkAiQuota, countAiCall, type QuotaCheckResult } from '../quota';
import { createRateLimiter, type RateLimitCheckFn, type RateLimitOptions } from '../rateLimit';
import {
  CoachFeedbackSchema,
  filterFeedbackErrorsByLearnerText
} from '../schemas';
import {
  extractGeminiReplyText,
  isLiveLabEnabled,
  liveFailureReasonOf,
  resolveLiveBaseUrl
} from './config';
import {
  isNonRetriableGeminiError,
  resolveGeminiModelChain
} from '../geminiModelFallback';

const MAX_BODY_BYTES = 32 * 1024;
const REQUEST_TIMEOUT_MS = 20_000;

export const LiveEvaluateTurnSchema = z.object({
  speaker: z.enum(['user', 'ai']),
  text: z.string().trim().min(1).max(2000)
});

export const LiveEvaluateRequestSchema = z
  .object({
    scenarioId: z.string().trim().min(1).max(120),
    level: z.enum(['A2', 'B1', 'B2']),
    l1: z.enum(['ru', 'uk', 'ua', 'en']).transform((v): 'ru' | 'ua' | 'en' => (v === 'uk' ? 'ua' : v)),
    turns: z.array(LiveEvaluateTurnSchema).min(1).max(40)
  })
  .strict();

export interface LiveEvaluateHandlerDeps {
  liveEnabled?: () => boolean;
  authEnabled?: () => boolean;
  getUser?: () => Promise<{ id: string } | null>;
  quota?: (userId: string) => Promise<QuotaCheckResult>;
  countCall?: (userId: string) => Promise<void>;
  rateLimit?: RateLimitCheckFn | RateLimitOptions;
  fetchImpl?: typeof globalThis.fetch;
}

function l1LanguageLabel(l1: 'ru' | 'ua' | 'en'): string {
  if (l1 === 'ua') return 'Ukrainian (Українська)';
  if (l1 === 'en') return 'English';
  return 'Russian (Русский)';
}

export function createLiveEvaluateHandler(
  deps: LiveEvaluateHandlerDeps = {}
): (req: Request) => Promise<Response> {
  const checkLiveEnabled = deps.liveEnabled ?? isLiveLabEnabled;
  const checkAuthEnabled = deps.authEnabled ?? isAuthEnabled;
  const resolveUser = deps.getUser ?? getSessionUser;
  const checkQuota = deps.quota ?? ((userId: string) => checkAiQuota(userId));
  const recordAiCall = deps.countCall ?? ((userId: string) => countAiCall(userId));
  const fetchFn = deps.fetchImpl ?? globalThis.fetch;
  const checkRateLimit: RateLimitCheckFn =
    typeof deps.rateLimit === 'function'
      ? deps.rateLimit
      : createRateLimiter(deps.rateLimit ?? { max: 20, windowMs: 10 * 60 * 1000 });

  return async (req: Request): Promise<Response> => {
    try {
      if (!checkLiveEnabled()) {
        return Response.json({ error: 'Not found' }, { status: 404 });
      }

      if (!checkRateLimit(req)) {
        return Response.json(
          { error: 'Too many requests, please try again later.' },
          { status: 429 }
        );
      }

      let authedUser: { id: string } | null = null;
      if (checkAuthEnabled()) {
        authedUser = await resolveUser();
        if (!authedUser) {
          return Response.json({ error: 'auth_required' }, { status: 401 });
        }
        const quotaResult = await checkQuota(authedUser.id);
        if (!quotaResult.allowed) {
          return Response.json(
            { error: 'quota_exceeded', limit: quotaResult.limit, plan: quotaResult.plan },
            { status: 402 }
          );
        }
      }

      const contentLength = req.headers.get('content-length');
      if (contentLength && Number(contentLength) > MAX_BODY_BYTES) {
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

      const parsed = LiveEvaluateRequestSchema.safeParse(jsonBody);
      if (!parsed.success) {
        return Response.json({ error: 'Invalid request payload' }, { status: 400 });
      }

      const learnerLines = parsed.data.turns
        .filter((t) => t.speaker === 'user')
        .map((t) => t.text);
      const combinedLearnerText = learnerLines.join(' ').trim();
      if (!combinedLearnerText) {
        return Response.json({ error: 'No learner utterances to evaluate.' }, { status: 400 });
      }

      const apiKey = process.env.GEMINI_API_KEY?.trim();
      if (!apiKey) {
        console.error('live_evaluate_unavailable reason=no_api_key');
        return Response.json({ error: 'live_evaluate_unavailable' }, { status: 503 });
      }

      const baseUrl = resolveLiveBaseUrl(process.env.GEMINI_API_BASE_URL);
      const models = resolveGeminiModelChain();
      const scenario = findScenario('norskprove', parsed.data.scenarioId);
      const langName = l1LanguageLabel(parsed.data.l1);

      // Security: rubric stays in systemInstruction; learner transcript is sent separately in contents.
      const systemInstructionText = [
        'You are a strict Norwegian Bokmål oral exam evaluator for Norskprøve muntlig (HK-dir).',
        `Target CEFR level: ${parsed.data.level}.`,
        `Feedback language (L1): ${langName}.`,
        `Scenario: ${scenario.title}.`,
        'Analyze ONLY the candidate (user) turns in the transcript provided in the user content part.',
        '1. Report ONLY real errors in grammar, V2 word order, articles, verb forms, prepositions, or vocabulary relevant to the target level.',
        '2. Never invent errors if the Norwegian is correct for the level: return status="ok", errors=[] and short praise in praise_l1.',
        '3. Every error.quote MUST be an exact substring from the candidate utterances.',
        '4. Keep explanations brief (max 2 sentences) in the L1 language.',
        '5. Optionally include one short better_version sentence and one short samhandling_l1 tip.'
      ].join('\n');

      const transcriptForModel = parsed.data.turns
        .map((turn) => `${turn.speaker === 'ai' ? 'Eksaminator' : 'Kandidat'}: ${turn.text}`)
        .join('\n');

      const payload = {
        systemInstruction: {
          parts: [{ text: systemInstructionText }]
        },
        contents: [
          {
            role: 'user',
            parts: [{ text: transcriptForModel }]
          }
        ],
        generationConfig: {
          responseMimeType: 'application/json',
          thinkingConfig: { thinkingLevel: 'LOW' },
          responseSchema: {
            type: 'OBJECT',
            properties: {
              status: { type: 'STRING', enum: ['ok', 'has_errors'] },
              errors: {
                type: 'ARRAY',
                items: {
                  type: 'OBJECT',
                  properties: {
                    quote: { type: 'STRING' },
                    fix: { type: 'STRING' },
                    type: {
                      type: 'STRING',
                      enum: [
                        'word_order',
                        'article',
                        'verb_form',
                        'preposition',
                        'vocabulary',
                        'spelling',
                        'other'
                      ]
                    },
                    rule_name_l1: { type: 'STRING' },
                    explanation_l1: { type: 'STRING' }
                  },
                  required: ['quote', 'fix', 'type', 'rule_name_l1', 'explanation_l1']
                }
              },
              praise_l1: { type: 'STRING' },
              level_estimate: { type: 'STRING', enum: ['A2', 'B1', 'B2'] },
              better_version: { type: 'STRING' },
              samhandling_l1: { type: 'STRING' }
            },
            required: ['status', 'errors', 'praise_l1', 'level_estimate']
          }
        }
      };

      const overallDeadline = Date.now() + 28_000;
      let lastError: unknown = new Error('gemini_request_failed');

      for (let i = 0; i < models.length; i++) {
        const model = models[i];
        const isLastModel = i === models.length - 1;
        const remainingMs = overallDeadline - Date.now();
        if (remainingMs <= 1000) {
          break;
        }
        const perModelCapMs =
          models.length > 1 && !isLastModel
            ? 12_000
            : isLastModel && models.length > 1
              ? 15_000
              : REQUEST_TIMEOUT_MS;
        const timeoutMs = Math.min(perModelCapMs, remainingMs);

        try {
          const res = await fetchFn(
            `${baseUrl}/models/${encodeURIComponent(model)}:generateContent`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'x-goog-api-key': apiKey
              },
              body: JSON.stringify(payload),
              signal: AbortSignal.timeout(timeoutMs)
            }
          );

          if (!res.ok) {
            throw new Error(`gemini_http_${res.status}`);
          }

          const rawJson = (await res.json()) as {
            candidates?: Array<{
              content?: { parts?: Array<{ text?: string; thought?: boolean }> };
            }>;
          };
          const text = extractGeminiReplyText(rawJson);
          if (!text.trim()) {
            throw new Error('gemini_empty_response');
          }

          const parsedFeedback = CoachFeedbackSchema.parse(JSON.parse(text));
          const feedback = filterFeedbackErrorsByLearnerText(parsedFeedback, combinedLearnerText);

          if (authedUser) {
            await recordAiCall(authedUser.id);
          }

          return Response.json({ feedback, combinedLearnerText }, { status: 200 });
        } catch (err) {
          lastError = err;
          if (isNonRetriableGeminiError(err) || isLastModel) {
            throw err;
          }
          console.warn(
            `live_evaluate_fallback from=${model} to=${models[i + 1]} reason=${liveFailureReasonOf(err)}`
          );
        }
      }

      throw lastError;
    } catch (err) {
      console.error(`live_evaluate_unavailable reason=${liveFailureReasonOf(err)}`);
      return Response.json({ error: 'live_evaluate_unavailable' }, { status: 503 });
    }
  };
}
