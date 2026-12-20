import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLiveSessionHandler } from '../src/server/live/liveSessionHandler';
import { createLiveWebrtcHandler } from '../src/server/live/liveWebrtcHandler';
import { createLiveCompleteHandler } from '../src/server/live/liveCompleteHandler';
import { createLiveEvaluateHandler } from '../src/server/live/liveEvaluateHandler';
import { resolveLiveBaseUrl } from '../src/server/live/config';
import { clearLiveSessions, getLiveSession, setLiveSession } from '../src/server/live/sessionStore';
import { applyLiveDataChannelEvent, type LiveEventState } from '../src/lib/live/useGeminiLive';
import type { RateLimitCheckFn } from '../src/server/rateLimit';

const alwaysDenyRateLimit: RateLimitCheckFn = Object.assign(() => false, {
  hits: new Map<string, { count: number; resetAt: number }>()
});

function initialEventState(): LiveEventState {
  return {
    status: 'listening',
    error: null,
    reconnectNotice: false,
    transcript: [],
    activeTranscriptIds: { user: null, ai: null },
    turnSeq: 0
  };
}

describe('Gemini Live 1 server handlers and security invariants', () => {
  const originalKey = process.env.GEMINI_API_KEY;
  const originalModel = process.env.GEMINI_MODEL;
  const originalLiveModel = process.env.GEMINI_LIVE_MODEL;
  const originalLiveVoice = process.env.GEMINI_LIVE_VOICE;
  const originalBaseUrl = process.env.GEMINI_API_BASE_URL;

  beforeEach(() => {
    clearLiveSessions();
    process.env.GEMINI_API_KEY = 'test-live-secret-key';
    delete process.env.GEMINI_MODEL;
    delete process.env.GEMINI_LIVE_MODEL;
    delete process.env.GEMINI_LIVE_VOICE;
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
    if (originalLiveVoice === undefined) delete process.env.GEMINI_LIVE_VOICE;
    else process.env.GEMINI_LIVE_VOICE = originalLiveVoice;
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

  it('creates store:false interaction with default voice Fola (nb-NO) and server-held auth_token', async () => {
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

    const [createUrl, createInit] = fetchMock.mock.calls[0];
    expect(String(createUrl)).toBe('https://generativelanguage.googleapis.com/v1beta/interactions');
    expect((createInit?.headers as Record<string, string>)['x-goog-api-key']).toBe(
      'test-live-secret-key'
    );
    const createPayload = JSON.parse(String(createInit?.body)) as {
      store?: boolean;
      model?: string;
      system_instruction?: string;
      generation_config?: { speech_config?: Array<{ voice: string; language: string }> };
    };
    expect(createPayload.store).toBe(false);
    expect(createPayload.model).toBe('gemini-live-1');
    expect(createPayload.generation_config?.speech_config).toEqual([
      { voice: 'Fola', language: 'nb-NO' }
    ]);
    expect(String(createPayload.system_instruction)).toContain('Eksamensmodus');

    expect(getLiveSession('inter_123')?.authToken).toBe('auth_tokens/ephemeral_secret_hex');
  });

  it('stateless POST /api/live/webrtc creates interaction + exchanges SDP in one serverless call without leaking secrets', async () => {
    const countCall = vi.fn().mockResolvedValue(undefined);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: 'inter_stateless_1' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ answer_sdp: 'v=0\r\nstateless-answer' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
      );

    const handler = createLiveWebrtcHandler({
      liveEnabled: () => true,
      authEnabled: () => true,
      getUser: async () => ({ id: 'user-live' }),
      quota: async () => ({ allowed: true, used: 0, limit: 20, plan: 'free' }),
      countCall,
      fetchImpl: fetchMock as unknown as typeof globalThis.fetch
    });

    const res = await handler(
      new Request('http://localhost/api/live/webrtc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scenarioId: 'arbeid-pres-b1',
          level: 'B1',
          l1: 'uk',
          mode: 'study',
          sdp: 'v=0\r\noffer'
        })
      })
    );

    expect(res.status).toBe(200);
    const data = (await res.json()) as Record<string, unknown>;
    expect(data.interactionId).toBe('inter_stateless_1');
    expect(data.model).toBe('gemini-live-1');
    expect(data.type).toBe('answer');
    expect(data.sdp).toBe('v=0\r\nstateless-answer');
    expect(typeof data.openingLine).toBe('string');
    expect(JSON.stringify(data)).not.toContain('test-live-secret-key');
    expect(countCall).toHaveBeenCalledTimes(1);
    expect(countCall).toHaveBeenCalledWith('user-live');

    const [createUrl, createInit] = fetchMock.mock.calls[0];
    expect(String(createUrl)).toBe('https://generativelanguage.googleapis.com/v1beta/interactions');
    const createBody = JSON.parse(String(createInit?.body)) as {
      store?: boolean;
      model?: string;
      generation_config?: { speech_config?: Array<{ voice: string; language: string }> };
    };
    expect(createBody.store).toBe(false);
    expect(createBody.model).toBe('gemini-live-1');
    expect(createBody.generation_config?.speech_config).toEqual([
      { voice: 'Fola', language: 'nb-NO' }
    ]);

    const [webrtcUrl, webrtcInit] = fetchMock.mock.calls[1];
    expect(String(webrtcUrl)).toBe(
      'https://generativelanguage.googleapis.com/v1beta/interactions/inter_stateless_1:webrtc'
    );
    expect((webrtcInit?.headers as Record<string, string>)['x-goog-api-key']).toBe(
      'test-live-secret-key'
    );
    expect(JSON.parse(String(webrtcInit?.body))).toEqual({ offer_sdp: 'v=0\r\noffer' });
  });

  it('stateless POST /api/live/webrtc best-effort cancels interaction if :webrtc exchange fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ id: 'inter_orphan_1' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
      )
      .mockResolvedValueOnce(new Response('{}', { status: 502 }))
      .mockResolvedValueOnce(new Response('{}', { status: 200 }));

    const handler = createLiveWebrtcHandler({
      liveEnabled: () => true,
      authEnabled: () => false,
      fetchImpl: fetchMock as unknown as typeof globalThis.fetch
    });

    const res = await handler(
      new Request('http://localhost/api/live/webrtc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scenarioId: 'arbeid-pres-b1',
          level: 'A2',
          l1: 'ru',
          mode: 'exam',
          sdp: 'v=0\r\noffer'
        })
      })
    );

    expect(res.status).toBe(503);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(String(fetchMock.mock.calls[2][0])).toBe(
      'https://generativelanguage.googleapis.com/v1beta/interactions/inter_orphan_1:cancel'
    );
    expect(fetchMock.mock.calls[2][1]?.method).toBe('POST');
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

  it('legacy webrtc handler blocks path traversal (400), unknown session (404), and proxies offer_sdp -> answer_sdp', async () => {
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

    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }));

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

  it('complete handler cancels interaction even on a cold serverless instance (empty store)', async () => {
    clearLiveSessions();
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }));

    const handler = createLiveCompleteHandler({
      liveEnabled: () => true,
      authEnabled: () => false,
      fetchImpl: fetchMock as unknown as typeof globalThis.fetch
    });

    const res = await handler(
      new Request('http://localhost/api/live/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ interactionId: 'inter_cold_instance' })
      })
    );
    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      'https://generativelanguage.googleapis.com/v1beta/interactions/inter_cold_instance:cancel'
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

  it('applyLiveDataChannelEvent parses official output.transcript.* (transcript_id + source) and lifecycle events', () => {
    let state = initialEventState();

    state = applyLiveDataChannelEvent(
      state,
      JSON.stringify({
        event_type: 'output.transcript.start',
        transcript_id: 'tr-user-1',
        source: 'user'
      }),
      100
    );
    state = applyLiveDataChannelEvent(
      state,
      JSON.stringify({
        event_type: 'output.transcript.delta',
        transcript_id: 'tr-user-1',
        source: 'user',
        transcription_type: 'interim',
        delta: 'Jeg bor i'
      }),
      110
    );
    expect(state.transcript[0]).toMatchObject({
      id: 'tr-user-1',
      speaker: 'user',
      text: 'Jeg bor i',
      isFinal: false
    });

    state = applyLiveDataChannelEvent(
      state,
      JSON.stringify({
        event_type: 'output.transcript.stop',
        transcript_id: 'tr-user-1',
        source: 'user',
        text: 'Jeg bor i Oslo.'
      }),
      120
    );
    expect(state.transcript[0]).toMatchObject({
      id: 'tr-user-1',
      speaker: 'user',
      text: 'Jeg bor i Oslo.',
      isFinal: true
    });

    // Model reply streamed in two final deltas
    state = applyLiveDataChannelEvent(
      state,
      JSON.stringify({
        event_type: 'output.audio.start'
      })
    );
    expect(state.status).toBe('speaking');

    state = applyLiveDataChannelEvent(
      state,
      JSON.stringify({
        event_type: 'output.transcript.delta',
        transcript_id: 'tr-ai-1',
        source: 'model',
        transcription_type: 'final',
        delta: 'Så fint! '
      }),
      130
    );
    state = applyLiveDataChannelEvent(
      state,
      JSON.stringify({
        event_type: 'output.transcript.delta',
        transcript_id: 'tr-ai-1',
        source: 'model',
        transcription_type: 'final',
        delta: 'Hvor jobber du?'
      }),
      140
    );
    state = applyLiveDataChannelEvent(
      state,
      JSON.stringify({
        event_type: 'output.transcript.stop',
        transcript_id: 'tr-ai-1',
        source: 'model'
      }),
      150
    );
    expect(state.transcript[1]).toMatchObject({
      id: 'tr-ai-1',
      speaker: 'ai',
      text: 'Så fint! Hvor jobber du?',
      isFinal: true
    });

    state = applyLiveDataChannelEvent(state, JSON.stringify({ event_type: 'output.interrupted' }));
    expect(state.status).toBe('listening');

    state = applyLiveDataChannelEvent(
      state,
      JSON.stringify({ event_type: 'interaction.status_update', status: 'in_progress' })
    );
    expect(state.status).toBe('thinking');

    state = applyLiveDataChannelEvent(
      state,
      JSON.stringify({ event_type: 'interaction.status_update', status: 'idle' })
    );
    expect(state.status).toBe('listening');

    state = applyLiveDataChannelEvent(
      state,
      JSON.stringify({ event_type: 'interaction.requires_reconnection' })
    );
    expect(state.reconnectNotice).toBe(true);

    state = applyLiveDataChannelEvent(
      state,
      JSON.stringify({ event_type: 'interaction.status_update', status: 'completed' })
    );
    expect(state.status).toBe('ended');

    state = applyLiveDataChannelEvent(
      state,
      JSON.stringify({ event_type: 'error', error: { code: 'internal_secret_detail' } })
    );
    expect(state.status).toBe('error');
    expect(state.error).not.toContain('internal_secret_detail');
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
