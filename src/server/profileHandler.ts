import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getSessionUser, isAuthEnabled } from './auth';
import { createRateLimiter, type RateLimitCheckFn, type RateLimitOptions } from './rateLimit';
import { getSupabaseAdmin } from './supabaseAdmin';

const MAX_BODY_BYTES = 4 * 1024; // 4 KB

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export const ProfilePatchSchema = z
  .object({
    l1: z.enum(['ru', 'uk', 'ua', 'en']).optional(),
    targetLevel: z.enum(['A2', 'B1', 'B2']).optional(),
    examDate: z
      .union([
        z.string().regex(DATE_REGEX, 'examDate must be YYYY-MM-DD'),
        z.literal(''),
        z.null()
      ])
      .optional()
  })
  .strict();

export type ProfilePatchInput = z.infer<typeof ProfilePatchSchema>;

export interface ProfileAdminClientLike {
  from: SupabaseClient['from'];
}

export interface ProfileHandlerDeps {
  authEnabled?: () => boolean;
  getUser?: () => Promise<{ id: string } | null>;
  getAdminClient?: () => ProfileAdminClientLike;
  rateLimit?: RateLimitCheckFn | RateLimitOptions;
}

function mapDbL1ToClient(dbL1: unknown): 'ru' | 'uk' | 'en' {
  if (dbL1 === 'ua' || dbL1 === 'uk') return 'uk';
  if (dbL1 === 'en') return 'en';
  return 'ru';
}

function mapClientL1ToDb(clientL1: 'ru' | 'uk' | 'ua' | 'en'): 'ru' | 'ua' | 'en' {
  if (clientL1 === 'uk' || clientL1 === 'ua') return 'ua';
  return clientL1;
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

export function createProfileGetHandler(
  deps: ProfileHandlerDeps = {}
): (req?: Request) => Promise<Response> {
  const checkAuthEnabled = deps.authEnabled ?? isAuthEnabled;
  const resolveUser = deps.getUser ?? getSessionUser;
  const resolveAdmin = deps.getAdminClient ?? getSupabaseAdmin;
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

      const client = resolveAdmin();
      const { data, error } = await client
        .from('profiles')
        .select('l1, target_level, exam_date')
        .eq('id', user.id)
        .maybeSingle();

      if (error) {
        return Response.json({ error: 'Internal error' }, { status: 500 });
      }

      const row = (data ?? null) as {
        l1?: string | null;
        target_level?: string | null;
        exam_date?: string | null;
      } | null;

      return Response.json(
        {
          l1: mapDbL1ToClient(row?.l1),
          targetLevel:
            row?.target_level === 'A2' || row?.target_level === 'B2'
              ? row.target_level
              : 'B1',
          examDate: typeof row?.exam_date === 'string' ? row.exam_date : null
        },
        { status: 200 }
      );
    } catch {
      return Response.json({ error: 'Internal error' }, { status: 500 });
    }
  };
}

export function createProfilePatchHandler(
  deps: ProfileHandlerDeps = {}
): (req: Request) => Promise<Response> {
  const checkAuthEnabled = deps.authEnabled ?? isAuthEnabled;
  const resolveUser = deps.getUser ?? getSessionUser;
  const resolveAdmin = deps.getAdminClient ?? getSupabaseAdmin;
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

      const parsed = ProfilePatchSchema.safeParse(bodyResult.data);
      if (!parsed.success) {
        return Response.json({ error: 'Invalid profile payload.' }, { status: 400 });
      }

      const patch: Record<string, unknown> = { id: user.id };
      if (parsed.data.l1 !== undefined) {
        patch.l1 = mapClientL1ToDb(parsed.data.l1);
      }
      if (parsed.data.targetLevel !== undefined) {
        patch.target_level = parsed.data.targetLevel;
      }
      if (parsed.data.examDate !== undefined) {
        patch.exam_date = parsed.data.examDate ? parsed.data.examDate : null;
      }

      const client = resolveAdmin();
      const { data, error } = await client
        .from('profiles')
        .upsert(patch, { onConflict: 'id' })
        .select('l1, target_level, exam_date')
        .single();

      if (error) {
        return Response.json({ error: 'Internal error' }, { status: 500 });
      }

      const row = data as {
        l1?: string | null;
        target_level?: string | null;
        exam_date?: string | null;
      };

      return Response.json(
        {
          l1: mapDbL1ToClient(row?.l1),
          targetLevel:
            row?.target_level === 'A2' || row?.target_level === 'B2'
              ? row.target_level
              : 'B1',
          examDate: typeof row?.exam_date === 'string' ? row.exam_date : null
        },
        { status: 200 }
      );
    } catch {
      return Response.json({ error: 'Internal error' }, { status: 500 });
    }
  };
}
