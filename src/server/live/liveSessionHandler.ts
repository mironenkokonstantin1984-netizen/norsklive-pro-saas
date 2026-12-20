import { z } from 'zod';
import { getSessionUser, isAuthEnabled } from '../auth';
import { findScenario } from '../fallback';
import { checkAiQuota, countAiCall, type QuotaCheckResult } from '../quota';
import { createRateLimiter, type RateLimitCheckFn, type RateLimitOptions } from '../rateLimit';
import {
  INTERACTION_ID_REGEX,
  getLiveMaxDurationSec,
  getLiveModel,
  getLiveVoice,
  isLiveLabEnabled,
  liveFailureReasonOf,
  resolveLiveBaseUrl
} from './config';
import { buildLiveExaminerInstruction } from './prompt';
import { setLiveSession } from './sessionStore';

const MAX_BODY_BYTES = 16 * 1024;
const REQUEST_TIMEOUT_MS = 15_000;

export const LiveSessionRequestSchema = z
  .object({
    scenarioId: z.string().trim().min(1).max(120),
    level: z.enum(['A2', 'B1', 'B2']),
    l1: z.enum(['ru', 'uk', 'ua', 'en']).transform((v): 'ru' | 'ua' | 'en' => (v === 'uk' ? 'ua' : v)),
    mode: z.enum(['study', 'exam'])
  })
  .strict();

export interface LiveSessionHandlerDeps {
  liveEnabled?: () => boolean;
  authEnabled?: () => boolean;
  getUser?: () => Promise<{ id: string } | null>;
  quota?: (userId: string) => Promise<QuotaCheckResult>;
  countCall?: (userId: string) => Promise<void>;
  rateLimit?: RateLimitCheckFn | RateLimitOptions;
  fetchImpl?: typeof globalThis.fetch;
  now?: () => number;
}

export function createLiveSessionHandler(
  deps: LiveSessionHandlerDeps = {}
): (req: Request) => Promise<Response> {
  const checkLiveEnabled = deps.liveEnabled ?? isLiveLabEnabled;
  const checkAuthEnabled = deps.authEnabled ?? isAuthEnabled;
  const resolveUser = deps.getUser ?? getSessionUser;
  const checkQuota = deps.quota ?? ((userId: string) => checkAiQuota(userId));
  const recordAiCall = deps.countCall ?? ((userId: string) => countAiCall(userId));
  const fetchFn = deps.fetchImpl ?? globalThis.fetch;
  const getNow = deps.now ?? (() => Date.now());
  const checkRateLimit: RateLimitCheckFn =
    typeof deps.rateLimit === 'function'
      ? deps.rateLimit
      : createRateLimiter(deps.rateLimit ?? { max: 10, windowMs: 10 * 60 * 1000 });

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

      const parsed = LiveSessionRequestSchema.safeParse(jsonBody);
      if (!parsed.success) {
        return Response.json({ error: 'Invalid request payload' }, { status: 400 });
      }

      const apiKey = process.env.GEMINI_API_KEY?.trim();
      if (!apiKey) {
        console.error('live_unavailable reason=no_api_key');
        return Response.json({ error: 'live_unavailable' }, { status: 503 });
      }

      const baseUrl = resolveLiveBaseUrl(process.env.GEMINI_API_BASE_URL);
      const model = getLiveModel();
      const maxDurationSec = getLiveMaxDurationSec();
      const voice = getLiveVoice();
      const scenario = findScenario('norskprove', parsed.data.scenarioId);
      const systemInstruction = buildLiveExaminerInstruction({
        scenario,
        level: parsed.data.level,
        l1: parsed.data.l1,
        mode: parsed.data.mode
      });

      const speechEntry = voice ? { language: 'nb-NO', voice } : { language: 'nb-NO' };

      const createRes = await fetchFn(`${baseUrl}/interactions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey
        },
        body: JSON.stringify({
          model,
          store: false,
          system_instruction: systemInstruction,
          generation_config: {
            thinking_level: 'minimal',
            speech_config: [speechEntry]
          }
        }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
      });

      if (!createRes.ok) {
        throw new Error(`gemini_http_${createRes.status}`);
      }

      const created = (await createRes.json()) as { id?: unknown };
      const interactionId = typeof created?.id === 'string' ? created.id.trim() : '';
      if (!interactionId || !INTERACTION_ID_REGEX.test(interactionId)) {
        throw new Error('gemini_invalid_interaction_id');
      }

      const nowMs = getNow();
      const expiresAtMs = nowMs + (maxDurationSec + 60) * 1000;
      const expireTimeIso = new Date(expiresAtMs).toISOString();

      const tokenRes = await fetchFn(
        `${baseUrl}/interactions/${encodeURIComponent(interactionId)}/auth_tokens`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey
          },
          body: JSON.stringify({ expire_time: expireTimeIso }),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
        }
      );

      if (!tokenRes.ok) {
        throw new Error(`gemini_token_http_${tokenRes.status}`);
      }

      const tokenData = (await tokenRes.json()) as {
        auth_token?: unknown;
        token?: unknown;
        name?: unknown;
      };
      const authToken =
        typeof tokenData?.auth_token === 'string' && tokenData.auth_token.trim()
          ? tokenData.auth_token.trim()
          : typeof tokenData?.token === 'string' && tokenData.token.trim()
            ? tokenData.token.trim()
            : typeof tokenData?.name === 'string' && tokenData.name.trim()
              ? tokenData.name.trim()
              : '';

      if (!authToken) {
        throw new Error('gemini_missing_auth_token');
      }

      setLiveSession(
        interactionId,
        {
          authToken,
          expiresAt: expiresAtMs,
          userId: authedUser?.id
        },
        nowMs
      );

      if (authedUser) {
        await recordAiCall(authedUser.id);
      }

      return Response.json(
        {
          interactionId,
          model,
          maxDurationSec,
          expiresAt: expireTimeIso,
          openingLine:
            (scenario as { openingLine?: string }).openingLine ??
            'Hei! Kan du fortelle litt om dette temaet?'
        },
        { status: 200 }
      );
    } catch (err) {
      console.error(`live_unavailable reason=${liveFailureReasonOf(err)}`);
      return Response.json({ error: 'live_unavailable' }, { status: 503 });
    }
  };
}
