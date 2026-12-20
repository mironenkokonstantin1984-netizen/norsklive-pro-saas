import { z } from 'zod';
import { getSessionUser, isAuthEnabled } from '../auth';
import { createRateLimiter, type RateLimitCheckFn, type RateLimitOptions } from '../rateLimit';
import {
  INTERACTION_ID_REGEX,
  isLiveLabEnabled,
  liveFailureReasonOf,
  resolveLiveBaseUrl
} from './config';
import { getLiveSession } from './sessionStore';

const MAX_BODY_BYTES = 64 * 1024;
const REQUEST_TIMEOUT_MS = 15_000;

export const LiveWebrtcRequestSchema = z
  .object({
    interactionId: z.string().regex(INTERACTION_ID_REGEX),
    sdp: z.string().min(1).max(60_000)
  })
  .strict();

export interface LiveWebrtcHandlerDeps {
  liveEnabled?: () => boolean;
  authEnabled?: () => boolean;
  getUser?: () => Promise<{ id: string } | null>;
  rateLimit?: RateLimitCheckFn | RateLimitOptions;
  fetchImpl?: typeof globalThis.fetch;
  now?: () => number;
}

export function createLiveWebrtcHandler(
  deps: LiveWebrtcHandlerDeps = {}
): (req: Request) => Promise<Response> {
  const checkLiveEnabled = deps.liveEnabled ?? isLiveLabEnabled;
  const checkAuthEnabled = deps.authEnabled ?? isAuthEnabled;
  const resolveUser = deps.getUser ?? getSessionUser;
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

      return Response.json({ sdp: answerSdp, type: 'answer' }, { status: 200 });
    } catch (err) {
      console.error(`live_unavailable reason=${liveFailureReasonOf(err)}`);
      return Response.json({ error: 'live_unavailable' }, { status: 503 });
    }
  };
}
