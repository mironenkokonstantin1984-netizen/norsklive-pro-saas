import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLiveSessionHandler } from '../src/server/live/liveSessionHandler';
import { createLiveWebrtcHandler } from '../src/server/live/liveWebrtcHandler';
import { createLiveCompleteHandler } from '../src/server/live/liveCompleteHandler';
import { createLiveEvaluateHandler } from '../src/server/live/liveEvaluateHandler';
import { resolveLiveBaseUrl } from '../src/server/live/config';
import { clearLiveSessions, getLiveSession, setLiveSession } from '../src/server/live/sessionStore';
import type { RateLimitCheckFn } from '../src/server/rateLimit';

const alwaysDenyRateLimit: RateLimitCheckFn = Object.assign(() => false, {
  hits: new Map<string, { count: number; resetAt: number }>()
});

describe('Gemini Live 1 server handlers and security invariants', () => {
  const originalKey = process.env.GEMINI_API_KEY;
  const originalModel = process.env.GEMINI_MODEL;
  const originalLiveModel = process.env.GEMINI_LIVE_MODEL;
  const originalBaseUrl = process.env.GEMINI_API_BASE_URL;

  beforeEach(() => {
    clearLiveSessions();
    process.env.GEMINI_API_KEY = 'test-live-secret-key';
    delete process.env.GEMINI_MODEL;
    delete process.env.GEMINI_LIVE_MODEL;
    delete process.env.GEMINI_API_BASE_URL;
  });

  afterEach(() => {
    clearLiveSessions();
    vi.restoreAllMocks();
    if (originalKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalKey;
    if (originalModel === undefined) delete process.env.GEMINI_MODEL;
    else process.env.GEMINI_MODEL = originalModel;
    if (originalLiveModel === undefined) delete process.env.GEMINI_LIVE_MODEL;
    else process.env.GEMINI_LIVE_MODEL = originalLiveModel;
    if (originalBaseUrl === undefined) delete process.env.GEMINI_API_BASE_URL;
    else process.env.GEMINI_API_BASE_URL = originalBaseUrl;
  });

  it('returns 404 for all 4 routes when LIVE_LAB_ENABLED is off', async () => {
    const off = () => false;
    const req = (url: string, body: unknown) =>
      new Request(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });

    expect(
      (
        await createLiveSessionHandler({ liveEnabled: off })(
          req('http://localhost/api/live/session', {
            scenarioId: 'arbeid-pres-b1',
            level: 'B1',
            l1: 'ru',
            mode: 'study'
          })
        )
      ).status
    ).toBe(404);

    expect(
      (
        await createLiveWebrtcHandler({ liveEnabled: off })(
          req('http://localhost/api/live/webrtc', { interactionId: 'int-1', sdp: 'v=0' })
        )
      ).status
    ).toBe(404);

    expect(
      (
        await createLiveCompleteHandler({ liveEnabled: off })(
          req('http://localhost/api/live/complete', { interactionId: 'int-1' })
        )
      ).status
    ).toBe(404);

    expect(
      (
        await createLiveEvaluateHandler({ liveEnabled: off })(
          req('http://localhost/api/live/evaluate', {
            scenarioId: 'arbeid-pres-b1',
            level: 'B1',
            l1: 'ru',
            turns: [{ speaker: 'user', text: 'Hei' }]
          })
        )
      ).status
    ).toBe(404);
  });

  it('enforces strict base URL allowlist against SSRF', () => {
    expect(resolveLiveBaseUrl('')).toBe('https://generativelanguage.googleapis.com/v1beta');
    expect(resolveLiveBaseUrl('https://aiplatform.eu.rep.googleapis.com/v1beta')).toBe(
      'https://aiplatform.eu.rep.googleapis.com/v1beta'
    );
    expect(() => resolveLiveBaseUrl('http://generativelanguage.googleapis.com/v1beta')).toThrow();
    expect(() => resolveLiveBaseUrl('https://evil.example.com/v1beta')).toThrow();
    expect(() =>
      resolveLiveBaseUrl('https://generativelanguage.googleapis.com/v1beta?key=bad')
    ).toThrow();
  });

  it('creates store:false interaction and server-held auth_token without leaking secret to client', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: 'inter_123' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ auth_token: 'auth_tokens/ephemeral_secret_hex' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
      );

    const handler = createLiveSessionHandler({
      liveEnabled: () => true,
      authEnabled: () => false,
      fetchImpl: fetchMock as unknown as typeof globalThis.fetch
    });

    const res = await handler(
      new Request('http://localhost/api/live/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scenarioId: 'arbeid-pres-b1',
          level: 'B1',
          l1: 'uk',
          mode: 'exam'
        })
      })
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.interactionId).toBe('inter_123');
    expect(body.model).toBe('gemini-live-1');
    expect(body.authToken).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain('ephemeral_secret_hex');
    expect(JSON.stringify(body)).not.toContain('test-live-secret-key');

    // First call: POST /interactions with store: false and x-goog-api-key header
    const [createUrl, createInit] = fetchMock.mock.calls[0];
    expect(String(createUrl)).toBe('https://generativelanguage.googleapis.com/v1beta/interactions');
    expect((createInit?.headers as Record<string, string>)['x-goog-api-key']).toBe(
      'test-live-secret-key'
    );
    const createPayload = JSON.parse(String(createInit?.body)) as Record<string, unknown>;
    expect(createPayload.store).toBe(false);
    expect(createPayload.model).toBe('gemini-live-1');
    expect(String(createPayload.system_instruction)).toContain('Eksamensmodus');

    // Second call: ephemeral token stored only server-side
    expect(getLiveSession('inter_123')?.authToken).toBe('auth_tokens/ephemeral_secret_hex');
  });

  it('rejects bad inputs (400), missing key (503 with safe log), and rate limit (429)', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const handler = createLiveSessionHandler({
      liveEnabled: () => true,
      authEnabled: () => false
    });
    expect(
      (
        await handler(
          new Request('http://localhost/api/live/session', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ level: 'Z9' })
          })
        )
      ).status
    ).toBe(400);

    delete process.env.GEMINI_API_KEY;
    const missingKeyRes = await handler(
      new Request('http://localhost/api/live/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scenarioId: 'arbeid-pres-b1',
          level: 'A2',
          l1: 'ru',
          mode: 'study'
        })
      })
    );
    expect(missingKeyRes.status).toBe(503);
    expect(errSpy).toHaveBeenCalledWith('live_unavailable reason=no_api_key');

    const limited = createLiveSessionHandler({
      liveEnabled: () => true,
      rateLimit: alwaysDenyRateLimit
    });
    expect(
      (
        await limited(
          new Request('http://localhost/api/live/session', {
            method: 'POST',
            body: '{}'
          })
        )
      ).status
    ).toBe(429);
  });

  it('webrtc handler blocks path traversal (400), unknown session (404), and proxies offer_sdp -> answer_sdp', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ answer_sdp: 'v=0\r\nanswer' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      })
    );

    const handler = createLiveWebrtcHandler({
      liveEnabled: () => true,
      authEnabled: () => false,
      fetchImpl: fetchMock as unknown as typeof globalThis.fetch
    });

    // Path traversal rejected
    expect(
      (
        await handler(
          new Request('http://localhost/api/live/webrtc', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ interactionId: '../evil', sdp: 'v=0' })
          })
        )
      ).status
    ).toBe(400);

    // Unknown session returns 404
    expect(
      (
        await handler(
          new Request('http://localhost/api/live/webrtc', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ interactionId: 'missing-id', sdp: 'v=0' })
          })
        )
      ).status
    ).toBe(404);

    setLiveSession('inter_ok', {
      authToken: 'auth_tokens/tok_abc',
      expiresAt: Date.now() + 60_000
    });

    const okRes = await handler(
      new Request('http://localhost/api/live/webrtc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ interactionId: 'inter_ok', sdp: 'v=0\r\noffer' })
      })
    );
    expect(okRes.status).toBe(200);
    expect(await okRes.json()).toEqual({ sdp: 'v=0\r\nanswer', type: 'answer' });

    const [webrtcUrl, webrtcInit] = fetchMock.mock.calls[0];
    expect(String(webrtcUrl)).toBe(
      'https://generativelanguage.googleapis.com/v1beta/interactions/inter_ok:webrtc'
    );
    expect((webrtcInit?.headers as Record<string, string>)['x-goog-api-key']).toBe(
      'auth_tokens/tok_abc'
    );
    expect(JSON.parse(String(webrtcInit?.body))).toEqual({ offer_sdp: 'v=0\r\noffer' });
  });

  it('complete handler revokes auth token, cancels interaction, and deletes from store', async () => {
    setLiveSession('inter_end', {
      authToken: 'auth_tokens/tok_999',
      expiresAt: Date.now() + 60_000
    });

    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response('{}', { status: 200 }));

    const handler = createLiveCompleteHandler({
      liveEnabled: () => true,
      authEnabled: () => false,
      fetchImpl: fetchMock as unknown as typeof globalThis.fetch
    });

    const res = await handler(
      new Request('http://localhost/api/live/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ interactionId: 'inter_end' })
      })
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(getLiveSession('inter_end')).toBeNull();
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      'https://generativelanguage.googleapis.com/v1beta/interactions/inter_end/auth_tokens/tok_999'
    );
    expect(fetchMock.mock.calls[0][1]?.method).toBe('DELETE');
    expect(String(fetchMock.mock.calls[1][0])).toBe(
      'https://generativelanguage.googleapis.com/v1beta/interactions/inter_end:cancel'
    );
  });

  it('evaluate handler calls gemini-3.8-flash without temperature, skips thought parts, and filters hallucinated quotes', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  { thought: true, text: 'internal reasoning' },
                  {
                    text: JSON.stringify({
                      status: 'has_errors',
                      praise_l1: 'Хорошая попытка.',
                      level_estimate: 'B1',
                      errors: [
                        {
                          quote: 'I dag jeg jobber',
                          fix: 'I dag jobber jeg',
                          type: 'word_order',
                          rule_name_l1: 'V2',
                          explanation_l1: 'Глагол должен быть на втором месте.'
                        },
                        {
                          quote: 'hallucinated phrase not spoken',
                          fix: 'other',
                          type: 'other',
                          rule_name_l1: 'Ghost',
                          explanation_l1: 'Should be filtered.'
                        }
                      ]
                    })
                  }
                ]
              }
            }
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
          turns: [
            { speaker: 'ai', text: 'Fortell om jobben din.' },
            { speaker: 'user', text: 'I dag jeg jobber på kontor.' }
          ]
        })
      })
    );

    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      feedback: { status: string; errors: Array<{ quote: string }> };
      combinedLearnerText: string;
    };
    expect(data.feedback.status).toBe('has_errors');
    expect(data.feedback.errors.map((e) => e.quote)).toEqual(['I dag jeg jobber']);

    const [evalUrl, evalInit] = fetchMock.mock.calls[0];
    expect(String(evalUrl)).toContain('gemini-3.8-flash:generateContent');
    const evalPayload = JSON.parse(String(evalInit?.body)) as {
      generationConfig?: Record<string, unknown>;
    };
    expect(evalPayload.generationConfig?.temperature).toBeUndefined();
    expect(evalPayload.generationConfig?.thinkingConfig).toEqual({ thinkingLevel: 'LOW' });
  });

  it('static security scan: client Live Lab files contain no Google API URLs, SDKs, or keys', () => {
    const dirs = [
      path.resolve(process.cwd(), 'src/lib/live'),
      path.resolve(process.cwd(), 'src/app/lab/live')
    ];
    const forbidden = [
      'generativelanguage.googleapis.com',
      '@google/genai',
      'GEMINI_API_KEY'
    ];

    for (const dir of dirs) {
      const files = fs.readdirSync(dir);
      for (const file of files) {
        const content = fs.readFileSync(path.join(dir, file), 'utf-8');
        for (const pattern of forbidden) {
          expect(content, `Found "${pattern}" in ${file}`).not.toContain(pattern);
        }
      }
    }
  });
});
