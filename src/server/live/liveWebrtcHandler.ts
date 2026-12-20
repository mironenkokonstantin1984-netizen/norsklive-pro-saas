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
import { getLiveSession, setLiveSession } from './sessionStore';

const MAX_BODY_BYTES = 64 * 1024;
const REQUEST_TIMEOUT_MS = 15_000;

export const StatelessLiveWebrtcRequestSchema = z
  .object({
    scenarioId: z.string().trim().min(1).max(120),
    level: z.enum(['A2', 'B1', 'B2']),
    l1: z
      .enum(['ru', 'uk', 'ua', 'en'])
      .transform((v): 'ru' | 'ua' | 'en' => (v === 'uk' ? 'ua' : v)),
    mode: z.enum(['study', 'exam']),
    sdp: z.string().min(1).max(60_000)
  })
  .strict();

export const LegacyLiveWebrtcRequestSchema = z
  .object({
    interactionId: z.string().regex(INTERACTION_ID_REGEX),
    sdp: z.string().min(1).max(60_000)
  })
  .strict();

export const LiveWebrtcRequestSchema = z.union([
  StatelessLiveWebrtcRequestSchema,
  LegacyLiveWebrtcRequestSchema
]);

export interface LiveWebrtcHandlerDeps {
  liveEnabled?: () => boolean;
  authEnabled?: () => boolean;
  getUser?: () => Promise<{ id: string } | null>;
  quota?: (userId: string) => Promise<QuotaCheckResult>;
  countCall?: (userId: string) => Promise<void>;
  rateLimit?: RateLimitCheckFn | RateLimitOptions;
  fetchImpl?: typeof globalThis.fetch;
  now?: () => number;
}

async function parseAnswerSdp(webrtcRes: Response): Promise<string> {
  const contentType = webrtcRes.headers.get('content-type') || '';
  let answerSdp = '';
  if (contentType.includes('application/sdp') || contentType.includes('text/plain')) {
    answerSdp = await webrtcRes.text();
  } else {
    const payload = (await webrtcRes.json()) as {
      answer_sdp?: unknown;
      sdp?: unknown;
    };
    if (typeof payload?.answer_sdp === 'string') {
      answerSdp = payload.answer_sdp;
    } else if (typeof payload?.sdp === 'string') {
      answerSdp = payload.sdp;
    }
  }
  if (!answerSdp.trim()) {
    throw new Error('gemini_missing_answer_sdp');
  }
  return answerSdp;
}

export function createLiveWebrtcHandler(
  deps: LiveWebrtcHandlerDeps = {}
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

      const parsed = LiveWebrtcRequestSchema.safeParse(jsonBody);
      if (!parsed.success) {
        return Response.json({ error: 'Invalid request payload' }, { status: 400 });
      }

      // Stateless single-roundtrip branch (safe on multi-instance Vercel serverless)
      if ('scenarioId' in parsed.data) {
        if (authedUser) {
          const quotaResult = await checkQuota(authedUser.id);
          if (!quotaResult.allowed) {
            return Response.json(
              { error: 'quota_exceeded', limit: quotaResult.limit, plan: quotaResult.plan },
              { status: 402 }
            );
          }
        }

        const apiKey = process.env.GEMINI_API_KEY?.trim();
        if (!apiKey) {
          console.error('live_unavailable reason=no_api_key');
          return Response.json({ error: 'live_unavailable' }, { status: 503 });
        }

        const baseUrl = resolveLiveBaseUrl(process.env.GEMINI_API_BASE_URL);
        const model = getLiveModel();
        const voice = getLiveVoice();
        const maxDurationSec = getLiveMaxDurationSec();
        const scenario = findScenario('norskprove', parsed.data.scenarioId);
        const systemInstruction = buildLiveExaminerInstruction({
          scenario,
          level: parsed.data.level,
          l1: parsed.data.l1,
          mode: parsed.data.mode
        });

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
              speech_config: [{ voice, language: 'nb-NO' }]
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

        let answerSdp: string;
        try {
          const webrtcRes = await fetchFn(
            `${baseUrl}/interactions/${encodeURIComponent(interactionId)}:webrtc`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'x-goog-api-key': apiKey
              },
              body: JSON.stringify({ offer_sdp: parsed.data.sdp }),
              signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
            }
          );

          if (!webrtcRes.ok) {
            throw new Error(`gemini_webrtc_http_${webrtcRes.status}`);
          }

          answerSdp = await parseAnswerSdp(webrtcRes);
        } catch (err) {
          await fetchFn(`${baseUrl}/interactions/${encodeURIComponent(interactionId)}:cancel`, {
            method: 'POST',
            headers: { 'x-goog-api-key': apiKey },
            signal: AbortSignal.timeout(5_000)
          }).catch(() => {
            // Best-effort cleanup so failed negotiations do not leave open sessions
          });
          throw err;
        }

        const nowMs = getNow();
        const expiresAtMs = nowMs + (maxDurationSec + 60) * 1000;
        const expiresAt = new Date(expiresAtMs).toISOString();

        // Optional local-instance metadata only; cross-instance complete calls still cancel cleanly.
        setLiveSession(
          interactionId,
          {
            authToken: '',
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
            expiresAt,
            openingLine:
              (scenario as { openingLine?: string }).openingLine ??
              'Hei! Kan du fortelle litt om dette temaet?',
            sdp: answerSdp,
            type: 'answer'
          },
          { status: 200 }
        );
      }

      // Legacy 2-step flow ({ interactionId, sdp }) kept for backwards compatibility
      const record = getLiveSession(parsed.data.interactionId, getNow());
      if (!record || (authedUser && record.userId && record.userId !== authedUser.id)) {
        return Response.json({ error: 'session_not_found' }, { status: 404 });
      }

      const baseUrl = resolveLiveBaseUrl(process.env.GEMINI_API_BASE_URL);
      const webrtcRes = await fetchFn(
        `${baseUrl}/interactions/${encodeURIComponent(parsed.data.interactionId)}:webrtc`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': record.authToken
          },
          body: JSON.stringify({ offer_sdp: parsed.data.sdp }),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
        }
      );

      if (!webrtcRes.ok) {
        throw new Error(`gemini_webrtc_http_${webrtcRes.status}`);
      }

      const answerSdp = await parseAnswerSdp(webrtcRes);
      return Response.json({ sdp: answerSdp, type: 'answer' }, { status: 200 });
    } catch (err) {
      console.error(`live_unavailable reason=${liveFailureReasonOf(err)}`);
      return Response.json({ error: 'live_unavailable' }, { status: 503 });
    }
  };
}
