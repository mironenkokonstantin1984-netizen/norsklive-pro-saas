import { z } from 'zod';
import { getSessionUser, isAuthEnabled } from '../auth';
import { createRateLimiter, type RateLimitCheckFn, type RateLimitOptions } from '../rateLimit';
import {
  INTERACTION_ID_REGEX,
  isLiveLabEnabled,
  liveFailureReasonOf,
  resolveLiveBaseUrl
} from './config';
import { deleteLiveSession, getLiveSession } from './sessionStore';

const MAX_BODY_BYTES = 4 * 1024;
const REQUEST_TIMEOUT_MS = 10_000;

export const LiveCompleteRequestSchema = z
  .object({
    interactionId: z.string().regex(INTERACTION_ID_REGEX)
  })
  .strict();

export interface LiveCompleteHandlerDeps {
  liveEnabled?: () => boolean;
  authEnabled?: () => boolean;
  getUser?: () => Promise<{ id: string } | null>;
  rateLimit?: RateLimitCheckFn | RateLimitOptions;
  fetchImpl?: typeof globalThis.fetch;
  now?: () => number;
}

export function createLiveCompleteHandler(
  deps: LiveCompleteHandlerDeps = {}
): (req: Request) => Promise<Response> {
  const checkLiveEnabled = deps.liveEnabled ?? isLiveLabEnabled;
  const checkAuthEnabled = deps.authEnabled ?? isAuthEnabled;
  const resolveUser = deps.getUser ?? getSessionUser;
  const fetchFn = deps.fetchImpl ?? globalThis.fetch;
  const getNow = deps.now ?? (() => Date.now());
  const checkRateLimit: RateLimitCheckFn =
    typeof deps.rateLimit === 'function'
      ? deps.rateLimit
      : createRateLimiter(deps.rateLimit ?? { max: 30, windowMs: 10 * 60 * 1000 });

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

      const parsed = LiveCompleteRequestSchema.safeParse(jsonBody);
      if (!parsed.success) {
        return Response.json({ error: 'Invalid request payload' }, { status: 400 });
      }

      const { interactionId } = parsed.data;
      const record = getLiveSession(interactionId, getNow());
      if (authedUser && record && record.userId && record.userId !== authedUser.id) {
        return Response.json({ error: 'session_not_found' }, { status: 404 });
      }

      const apiKey = process.env.GEMINI_API_KEY?.trim();
      if (apiKey) {
        const baseUrl = resolveLiveBaseUrl(process.env.GEMINI_API_BASE_URL);
        if (record?.authToken) {
          const tokenId = record.authToken.replace(/^auth_tokens\//, '');
          await fetchFn(
            `${baseUrl}/interactions/${encodeURIComponent(interactionId)}/auth_tokens/${encodeURIComponent(tokenId)}`,
            {
              method: 'DELETE',
              headers: { 'x-goog-api-key': apiKey },
              signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
            }
          ).catch(() => {
            // Best-effort token revocation
          });
        }

        await fetchFn(`${baseUrl}/interactions/${encodeURIComponent(interactionId)}:cancel`, {
          method: 'POST',
          headers: { 'x-goog-api-key': apiKey },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
        }).catch(() => {
          // Best-effort session cancellation
        });
      }

      deleteLiveSession(interactionId);
      return Response.json({ ok: true }, { status: 200 });
    } catch (err) {
      console.error(`live_unavailable reason=${liveFailureReasonOf(err)}`);
      return Response.json({ error: 'live_unavailable' }, { status: 503 });
    }
  };
}
