import { describe, expect, it, vi } from 'vitest';
import {
  createProfileGetHandler,
  createProfilePatchHandler,
  type ProfileAdminClientLike
} from '../src/server/profileHandler';
import {
  createSessionsFinishHandler,
  type SessionFinishAdminClientLike
} from '../src/server/sessionsFinishHandler';
import type { RateLimitCheckFn } from '../src/server/rateLimit';

const alwaysDenyRateLimit: RateLimitCheckFn = Object.assign(() => false, {
  hits: new Map<string, { count: number; resetAt: number }>()
});

function makeProfileMockClient(options: {
  selectResult?: { data: unknown; error: unknown };
  upsertResult?: { data: unknown; error: unknown };
  onUpsert?: (payload: Record<string, unknown>) => void;
}): ProfileAdminClientLike {
  return {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => options.selectResult ?? { data: null, error: null }
        })
      }),
      upsert: (payload: Record<string, unknown>) => {
        options.onUpsert?.(payload);
        return {
          select: () => ({
            single: async () => options.upsertResult ?? { data: payload, error: null }
          })
        };
      }
    })
  } as unknown as ProfileAdminClientLike;
}

function makeFinishMockClient(options: {
  latestSession?: { data: unknown; error: unknown };
  updateError?: unknown;
  onUpdate?: (payload: Record<string, unknown>, id: string, userId: string) => void;
}): SessionFinishAdminClientLike {
  return {
    from: () => ({
      select: () => ({
        eq: () => ({
          is: () => ({
            order: () => ({
              limit: () => ({
                maybeSingle: async () => options.latestSession ?? { data: null, error: null }
              })
            })
          })
        })
      }),
      update: (payload: Record<string, unknown>) => ({
        eq: (_col1: string, id: string) => ({
          eq: async (_col2: string, userId: string) => {
            options.onUpdate?.(payload, id, userId);
            return { error: options.updateError ?? null };
          }
        })
      })
    })
  } as unknown as SessionFinishAdminClientLike;
}

describe('Stage 2 /api/profile handlers', () => {
  it('GET returns 204 when auth is disabled', async () => {
    const handler = createProfileGetHandler({ authEnabled: () => false });
    const res = await handler(new Request('http://localhost/api/profile'));
    expect(res.status).toBe(204);
  });

  it('GET returns 401 when unauthenticated', async () => {
    const handler = createProfileGetHandler({
      authEnabled: () => true,
      getUser: async () => null
    });
    const res = await handler(new Request('http://localhost/api/profile'));
    expect(res.status).toBe(401);
  });

  it('GET maps database l1=ua to client uk', async () => {
    const handler = createProfileGetHandler({
      authEnabled: () => true,
      getUser: async () => ({ id: 'user-1' }),
      getAdminClient: () =>
        makeProfileMockClient({
          selectResult: {
            data: { l1: 'ua', target_level: 'B2', exam_date: '2027-02-15' },
            error: null
          }
        })
    });
    const res = await handler(new Request('http://localhost/api/profile'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      l1: 'uk',
      targetLevel: 'B2',
      examDate: '2027-02-15'
    });
  });

  it('GET returns 429 when rate limited and 500 on DB error', async () => {
    const limited = createProfileGetHandler({
      rateLimit: alwaysDenyRateLimit
    });
    expect((await limited(new Request('http://localhost/api/profile'))).status).toBe(429);

    const errored = createProfileGetHandler({
      authEnabled: () => true,
      getUser: async () => ({ id: 'user-1' }),
      getAdminClient: () =>
        makeProfileMockClient({ selectResult: { data: null, error: new Error('db down') } })
    });
    expect((await errored(new Request('http://localhost/api/profile'))).status).toBe(500);
  });

  it('PATCH maps uk to ua and persists targetLevel and examDate', async () => {
    let captured: Record<string, unknown> = {};
    const handler = createProfilePatchHandler({
      authEnabled: () => true,
      getUser: async () => ({ id: 'user-2' }),
      getAdminClient: () =>
        makeProfileMockClient({
          onUpsert: (payload) => {
            captured = payload;
          },
          upsertResult: {
            data: { l1: 'ua', target_level: 'A2', exam_date: '2027-03-01' },
            error: null
          }
        })
    });

    const req = new Request('http://localhost/api/profile', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ l1: 'uk', targetLevel: 'A2', examDate: '2027-03-01' })
    });
    const res = await handler(req);
    expect(res.status).toBe(200);
    expect(captured).toEqual({
      id: 'user-2',
      l1: 'ua',
      target_level: 'A2',
      exam_date: '2027-03-01'
    });
    expect(await res.json()).toEqual({
      l1: 'uk',
      targetLevel: 'A2',
      examDate: '2027-03-01'
    });
  });

  it('PATCH returns 400 on invalid payload, 413 on oversized body, 401 unauthed, 429 rate-limited, 500 DB error', async () => {
    const baseDeps = {
      authEnabled: () => true,
      getUser: async () => ({ id: 'user-2' }),
      getAdminClient: () => makeProfileMockClient({})
    };

    const handler = createProfilePatchHandler(baseDeps);
    const badDate = await handler(
      new Request('http://localhost/api/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ examDate: 'not-a-date' })
      })
    );
    expect(badDate.status).toBe(400);

    const extraKey = await handler(
      new Request('http://localhost/api/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ l1: 'ru', unknownField: true })
      })
    );
    expect(extraKey.status).toBe(400);

    const huge = await handler(
      new Request('http://localhost/api/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pad: 'a'.repeat(5000) })
      })
    );
    expect(huge.status).toBe(413);

    const unauth = createProfilePatchHandler({ authEnabled: () => true, getUser: async () => null });
    expect(
      (await unauth(new Request('http://localhost/api/profile', { method: 'PATCH', body: '{}' })))
        .status
    ).toBe(401);

    const limited = createProfilePatchHandler({ rateLimit: alwaysDenyRateLimit });
    expect(
      (await limited(new Request('http://localhost/api/profile', { method: 'PATCH', body: '{}' })))
        .status
    ).toBe(429);

    const failing = createProfilePatchHandler({
      authEnabled: () => true,
      getUser: async () => ({ id: 'user-2' }),
      getAdminClient: () =>
        makeProfileMockClient({ upsertResult: { data: null, error: new Error('db fail') } })
    });
    expect(
      (
        await failing(
          new Request('http://localhost/api/profile', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ l1: 'en' })
          })
        )
      ).status
    ).toBe(500);
  });
});

describe('Stage 2 /api/sessions/finish handler', () => {
  it('returns 204 when auth is off and 401 when unauthenticated', async () => {
    const off = createSessionsFinishHandler({ authEnabled: () => false });
    expect(
      (
        await off(
          new Request('http://localhost/api/sessions/finish', {
            method: 'POST',
            body: JSON.stringify({ scoreJson: {} })
          })
        )
      ).status
    ).toBe(204);

    const unauth = createSessionsFinishHandler({
      authEnabled: () => true,
      getUser: async () => null
    });
    expect(
      (
        await unauth(
          new Request('http://localhost/api/sessions/finish', {
            method: 'POST',
            body: JSON.stringify({ scoreJson: {} })
          })
        )
      ).status
    ).toBe(401);
  });

  it('updates the latest open session with ended_at and score_json', async () => {
    const updateSpy = vi.fn();
    const fixedNow = new Date('2026-12-20T12:00:00.000Z');
    const handler = createSessionsFinishHandler({
      authEnabled: () => true,
      getUser: async () => ({ id: 'user-9' }),
      now: () => fixedNow,
      getAdminClient: () =>
        makeFinishMockClient({
          latestSession: { data: { id: 'sess-123' }, error: null },
          onUpdate: updateSpy
        })
    });

    const scoreJson = { learnerTurnCount: 4, hasEnoughData: true };
    const res = await handler(
      new Request('http://localhost/api/sessions/finish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scoreJson })
      })
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      updated: true,
      sessionId: 'sess-123',
      endedAt: fixedNow.toISOString()
    });
    expect(updateSpy).toHaveBeenCalledWith(
      { ended_at: fixedNow.toISOString(), score_json: scoreJson },
      'sess-123',
      'user-9'
    );
  });

  it('returns { updated: false } when no open session exists', async () => {
    const handler = createSessionsFinishHandler({
      authEnabled: () => true,
      getUser: async () => ({ id: 'user-9' }),
      getAdminClient: () => makeFinishMockClient({ latestSession: { data: null, error: null } })
    });
    const res = await handler(
      new Request('http://localhost/api/sessions/finish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scoreJson: { ok: true } })
      })
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ updated: false });
  });

  it('returns 400 on bad payload, 429 when rate limited, and 500 on DB error', async () => {
    const handler = createSessionsFinishHandler({
      authEnabled: () => true,
      getUser: async () => ({ id: 'user-9' }),
      getAdminClient: () => makeFinishMockClient({})
    });
    expect(
      (
        await handler(
          new Request('http://localhost/api/sessions/finish', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ scoreJson: 'invalid' })
          })
        )
      ).status
    ).toBe(400);

    const limited = createSessionsFinishHandler({ rateLimit: alwaysDenyRateLimit });
    expect(
      (
        await limited(
          new Request('http://localhost/api/sessions/finish', {
            method: 'POST',
            body: '{}'
          })
        )
      ).status
    ).toBe(429);

    const dbErr = createSessionsFinishHandler({
      authEnabled: () => true,
      getUser: async () => ({ id: 'user-9' }),
      getAdminClient: () =>
        makeFinishMockClient({
          latestSession: { data: { id: 'sess-123' }, error: null },
          updateError: new Error('update failed')
        })
    });
    expect(
      (
        await dbErr(
          new Request('http://localhost/api/sessions/finish', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ scoreJson: { ok: true } })
          })
        )
      ).status
    ).toBe(500);
  });
});
