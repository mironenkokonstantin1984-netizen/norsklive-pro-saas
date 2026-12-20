import { getSessionUser, isAuthEnabled } from './auth';
import { createRateLimiter, type RateLimitCheckFn, type RateLimitOptions } from './rateLimit';
import {
  getLatestSessionWithTurns,
  type PracticeSessionRow,
  type TurnRow
} from './sessions';

export interface CurrentSessionHandlerDeps {
  authEnabled?: () => boolean;
  getUser?: () => Promise<{ id: string } | null>;
  getLatestSessionWithTurns?: (
    userId: string
  ) => Promise<{ session: PracticeSessionRow | null; turns: TurnRow[] }>;
  rateLimit?: RateLimitCheckFn | RateLimitOptions;
}

export function createCurrentSessionHandler(
  deps: CurrentSessionHandlerDeps = {}
): (req?: Request) => Promise<Response> {
  const checkAuthEnabled = deps.authEnabled ?? isAuthEnabled;
  const resolveUser = deps.getUser ?? getSessionUser;
  const fetchLatest =
    deps.getLatestSessionWithTurns ??
    ((userId: string) => getLatestSessionWithTurns(userId));
  const checkRateLimit: RateLimitCheckFn =
    typeof deps.rateLimit === 'function'
      ? deps.rateLimit
      : createRateLimiter(deps.rateLimit ?? { max: 60, windowMs: 10 * 60 * 1000 });

  return async (req?: Request): Promise<Response> => {
    try {
      if (req && !checkRateLimit(req)) {
        return Response.json(
          { error: 'Too many requests, please try again later.' },
          { status: 429 }
        );
      }

      if (!checkAuthEnabled()) {
        return new Response(null, { status: 204 });
      }

      const user = await resolveUser();
      if (!user) {
        return Response.json({ error: 'auth_required' }, { status: 401 });
      }

      const data = await fetchLatest(user.id);
      return Response.json(data, { status: 200 });
    } catch {
      return Response.json({ error: 'Internal error' }, { status: 500 });
    }
  };
}
