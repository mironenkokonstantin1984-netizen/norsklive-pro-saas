// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCoachHandler } from '../src/server/coachHandler';
import { createLiveEvaluateHandler } from '../src/server/live/liveEvaluateHandler';
import { resolveGeminiModelChain } from '../src/server/geminiModelFallback';

const COACH_BODY = {
  module: 'norskprove' as const,
  scenarioId: 'np-b1b2-velferd-hjemmekontor',
  level: 'B1' as const,
  l1: 'ru' as const,
  persona: 'standard' as const,
  userText: 'Jeg bor i Bergen.',
  history: [],
  usedWords: []
};

const OK_COACH_REPLY = {
  reply_norsk: 'Så fint! Hvor lenge har du bodd der?',
  reply_l1: 'Как здорово! Как долго ты там живёшь?',
  feedback: {
    status: 'ok',
    errors: [],
    praise_l1: 'Всё верно.',
    level_estimate: 'A2'
  },
  next_hints: []
};

const OK_EVAL_FEEDBACK = {
  status: 'ok',
  errors: [],
  praise_l1: 'Хорошая фраза.',
  level_estimate: 'B1'
};

function makeCoachRequest() {
  return new Request('http://localhost/api/coach', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(COACH_BODY)
  });
}

function makeOkCoachResponse() {
  return new Response(
    JSON.stringify({
      candidates: [
        { content: { parts: [{ text: JSON.stringify(OK_COACH_REPLY) }] } }
      ]
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
}

function makeAuthedDeps(countCall: () => Promise<void>) {
  return {
    authEnabled: () => true,
    getUser: async () => ({ id: 'user-fallback' }),
    quota: async () => ({ allowed: true, used: 2, limit: 20, plan: 'free' as const }),
    countCall,
    getOrCreateSession: async () => ({
      id: 'sess-fb',
      user_id: 'user-fallback',
      module: 'norskprove',
      scenario_id: COACH_BODY.scenarioId,
      level: 'B1',
      started_at: new Date().toISOString()
    }),
    appendTurns: async () => {}
  };
}

describe('Gemini model fallback chain (3.8 -> 3.6)', () => {
  let prevKey: string | undefined;
  let prevModel: string | undefined;
  let prevFallback: string | undefined;
  let prevAllow: string | undefined;

  beforeEach(() => {
    prevKey = process.env.GEMINI_API_KEY;
    prevModel = process.env.GEMINI_MODEL;
    prevFallback = process.env.GEMINI_FALLBACK_MODEL;
    prevAllow = process.env.COACH_ALLOW_FALLBACK;

    process.env.GEMINI_API_KEY = 'secret-fb-key-999';
    delete process.env.GEMINI_MODEL;
    delete process.env.GEMINI_FALLBACK_MODEL;
    delete process.env.COACH_ALLOW_FALLBACK;
  });

  afterEach(() => {
    if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevKey;
    if (prevModel === undefined) delete process.env.GEMINI_MODEL;
    else process.env.GEMINI_MODEL = prevModel;
    if (prevFallback === undefined) delete process.env.GEMINI_FALLBACK_MODEL;
    else process.env.GEMINI_FALLBACK_MODEL = prevFallback;
    if (prevAllow === undefined) delete process.env.COACH_ALLOW_FALLBACK;
    else process.env.COACH_ALLOW_FALLBACK = prevAllow;
    vi.restoreAllMocks();
  });

  it('resolveGeminiModelChain resolves defaults, custom values, dedupes, and disables cleanly', () => {
    expect(resolveGeminiModelChain({})).toEqual(['gemini-3.8-flash', 'gemini-3.6-flash']);
    expect(resolveGeminiModelChain({ GEMINI_MODEL: 'gemini-3.9-flash' })).toEqual([
      'gemini-3.9-flash',
      'gemini-3.6-flash'
    ]);
    expect(resolveGeminiModelChain({ GEMINI_MODEL: 'gemini-3.6-flash' })).toEqual([
      'gemini-3.6-flash'
    ]);
    expect(
      resolveGeminiModelChain({
        GEMINI_MODEL: 'gemini-3.8-flash',
        GEMINI_FALLBACK_MODEL: 'gemini-3.6-flash-lite'
      })
    ).toEqual(['gemini-3.8-flash', 'gemini-3.6-flash-lite']);
    expect(resolveGeminiModelChain({ GEMINI_FALLBACK_MODEL: 'none' })).toEqual([
      'gemini-3.8-flash'
    ]);
    expect(resolveGeminiModelChain({ GEMINI_FALLBACK_MODEL: 'OFF' })).toEqual([
      'gemini-3.8-flash'
    ]);
    expect(resolveGeminiModelChain({ GEMINI_FALLBACK_MODEL: 'false' })).toEqual([
      'gemini-3.8-flash'
    ]);
  });

  it('falls back from gemini-3.8-flash to gemini-3.6-flash on 503, counts quota once, and logs safely', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const countCall = vi.fn().mockResolvedValue(undefined);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('{}', { status: 503 }))
      .mockResolvedValueOnce(makeOkCoachResponse());

    const res = await createCoachHandler({
      ...makeAuthedDeps(countCall),
      fetchImpl: fetchMock as unknown as typeof globalThis.fetch
    })(makeCoachRequest());

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(OK_COACH_REPLY);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0][0])).toContain('gemini-3.8-flash:generateContent');
    expect(String(fetchMock.mock.calls[1][0])).toContain('gemini-3.6-flash:generateContent');
    expect(countCall).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledWith(
      'coach_model_fallback from=gemini-3.8-flash to=gemini-3.6-flash reason=gemini_http_503'
    );
    expect(JSON.stringify(warnSpy.mock.calls)).not.toContain('secret-fb-key-999');
    expect(JSON.stringify(warnSpy.mock.calls)).not.toContain('Jeg bor i Bergen');
  });

  it('falls back on primary TimeoutError and counts quota once', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const countCall = vi.fn().mockResolvedValue(undefined);
    const timeoutErr = new Error('The operation was aborted due to timeout');
    timeoutErr.name = 'TimeoutError';

    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(timeoutErr)
      .mockResolvedValueOnce(makeOkCoachResponse());

    const res = await createCoachHandler({
      ...makeAuthedDeps(countCall),
      fetchImpl: fetchMock as unknown as typeof globalThis.fetch
    })(makeCoachRequest());

    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[1][0])).toContain('gemini-3.6-flash:generateContent');
    expect(countCall).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledWith(
      'coach_model_fallback from=gemini-3.8-flash to=gemini-3.6-flash reason=gemini_timeout'
    );
  });

  it('falls back on HTTP 429 rate limit', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('{}', { status: 429 }))
      .mockResolvedValueOnce(makeOkCoachResponse());

    const res = await createCoachHandler({
      fetchImpl: fetchMock as unknown as typeof globalThis.fetch
    })(makeCoachRequest());

    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[1][0])).toContain('gemini-3.6-flash:generateContent');
  });

  it('does not call fallback on non-retriable HTTP 403', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response('{}', { status: 403 }));

    const res = await createCoachHandler({
      fetchImpl: fetchMock as unknown as typeof globalThis.fetch
    })(makeCoachRequest());

    expect(res.status).toBe(503);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(warnSpy).not.toHaveBeenCalled();
    expect(errSpy).toHaveBeenCalledWith('coach_unavailable reason=gemini_http_403');
  });

  it('returns 503 and counts quota zero times when both primary and fallback return 503', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const countCall = vi.fn().mockResolvedValue(undefined);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('{}', { status: 503 }))
      .mockResolvedValueOnce(new Response('{}', { status: 503 }));

    const res = await createCoachHandler({
      ...makeAuthedDeps(countCall),
      fetchImpl: fetchMock as unknown as typeof globalThis.fetch
    })(makeCoachRequest());

    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: 'coach_unavailable' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(countCall).not.toHaveBeenCalled();
  });

  it('respects GEMINI_FALLBACK_MODEL=none and calls only the primary model', async () => {
    process.env.GEMINI_FALLBACK_MODEL = 'none';
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response('{}', { status: 503 }));

    const res = await createCoachHandler({
      fetchImpl: fetchMock as unknown as typeof globalThis.fetch
    })(makeCoachRequest());

    expect(res.status).toBe(503);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain('gemini-3.8-flash:generateContent');
  });

  it('liveEvaluateHandler falls back from gemini-3.8-flash to gemini-3.6-flash on 503', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('{}', { status: 503 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [
              { content: { parts: [{ text: JSON.stringify(OK_EVAL_FEEDBACK) }] } }
            ]
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );

    const handler = createLiveEvaluateHandler({
      liveEnabled: () => true,
      authEnabled: () => false,
      fetchImpl: fetchMock as unknown as typeof globalThis.fetch
    });

    const res = await handler(
      new Request('http://localhost/api/live/evaluate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scenarioId: 'arbeid-pres-b1',
          level: 'B1',
          l1: 'ru',
          turns: [{ speaker: 'user', text: 'Jeg bor i Oslo og liker jobben min.' }]
        })
      })
    );

    expect(res.status).toBe(200);
    const data = (await res.json()) as { feedback: typeof OK_EVAL_FEEDBACK };
    expect(data.feedback).toEqual(OK_EVAL_FEEDBACK);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0][0])).toContain('gemini-3.8-flash:generateContent');
    expect(String(fetchMock.mock.calls[1][0])).toContain('gemini-3.6-flash:generateContent');
    expect(warnSpy).toHaveBeenCalledWith(
      'live_evaluate_fallback from=gemini-3.8-flash to=gemini-3.6-flash reason=gemini_http_503'
    );
  });
});
