import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getSessionUser, isAuthEnabled } from './auth';
import { createRateLimiter, type RateLimitCheckFn, type RateLimitOptions } from './rateLimit';
import { getSupabaseAdmin } from './supabaseAdmin';

const MAX_BODY_BYTES = 16 * 1024; // 16 KB

export const SessionFinishSchema = z
  .object({
    scoreJson: z.record(z.string(), z.unknown())
  })
  .strict();

export interface SessionFinishAdminClientLike {
  from: SupabaseClient['from'];
}

export interface SessionFinishDeps {
  authEnabled?: () => boolean;
  getUser?: () => Promise<{ id: string } | null>;
  getAdminClient?: () => SessionFinishAdminClientLike;
  rateLimit?: RateLimitCheckFn | RateLimitOptions;
  now?: () => Date;
}

async function readJsonWithCap(req: Request, maxBytes: number): Promise<
  | { ok: true; data: unknown }
  | { ok: false; status: 400 | 413; error: string }
> {
  const contentLength = req.headers.get('content-length');
  if (contentLength) {
    const parsedLength = Number(contentLength);
    if (Number.isFinite(parsedLength) && parsedLength > maxBytes) {
      return { ok: false, status: 413, error: 'Payload too large.' };
    }
  }

  const rawText = await req.text();
  if (new TextEncoder().encode(rawText).byteLength > maxBytes) {
    return { ok: false, status: 413, error: 'Payload too large.' };
  }

  try {
    return { ok: true, data: JSON.parse(rawText) };
  } catch {
    return { ok: false, status: 400, error: 'Invalid JSON body.' };
  }
}

export function createSessionsFinishHandler(
  deps: SessionFinishDeps = {}
): (req: Request) => Promise<Response> {
  const checkAuthEnabled = deps.authEnabled ?? isAuthEnabled;
  const resolveUser = deps.getUser ?? getSessionUser;
  const resolveAdmin = deps.getAdminClient ?? getSupabaseAdmin;
  const getNow = deps.now ?? (() => new Date());
  const checkRateLimit: RateLimitCheckFn =
    typeof deps.rateLimit === 'function'
      ? deps.rateLimit
      : createRateLimiter(deps.rateLimit ?? { max: 30, windowMs: 10 * 60 * 1000 });

  return async (req: Request): Promise<Response> => {
    try {
      if (!checkRateLimit(req)) {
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

      const bodyResult = await readJsonWithCap(req, MAX_BODY_BYTES);
      if (!bodyResult.ok) {
        return Response.json({ error: bodyResult.error }, { status: bodyResult.status });
      }

      const parsed = SessionFinishSchema.safeParse(bodyResult.data);
      if (!parsed.success) {
        return Response.json({ error: 'Invalid session finish payload.' }, { status: 400 });
      }

      const client = resolveAdmin();
      const { data: latest, error: selectErr } = await client
        .from('practice_sessions')
        .select('id')
        .eq('user_id', user.id)
        .is('ended_at', null)
        .order('started_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (selectErr) {
        return Response.json({ error: 'Internal error' }, { status: 500 });
      }

      if (!latest || typeof (latest as { id?: unknown }).id !== 'string') {
        return Response.json({ updated: false }, { status: 200 });
      }

      const sessionId = (latest as { id: string }).id;
      const endedAt = getNow().toISOString();

      const { error: updateErr } = await client
        .from('practice_sessions')
        .update({
          ended_at: endedAt,
          score_json: parsed.data.scoreJson
        })
        .eq('id', sessionId)
        .eq('user_id', user.id);

      if (updateErr) {
        return Response.json({ error: 'Internal error' }, { status: 500 });
      }

      return Response.json({ updated: true, sessionId, endedAt }, { status: 200 });
    } catch {
      return Response.json({ error: 'Internal error' }, { status: 500 });
    }
  };
}
