// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCoachHandler, resolveGeminiBaseUrl } from '../src/server/coachHandler';
import { checkAiQuota, type QuotaAdminClientLike } from '../src/server/quota';
import { createTranscribeHandler } from '../src/server/voiceLabTranscribe';
import { countScenariosForTopic } from '../src/components/practice/TopicSheet';
import { addWordToDeck, calculatePracticeScores } from '../src/lib/practice/resultData';
import { readWordsProgress } from '../src/lib/words/progress';
import { computePathProgressPercent } from '../src/components/path/PathHome';
import { createRateLimiter } from '../src/server/rateLimit';
import { createCurrentSessionHandler } from '../src/server/sessionsCurrentHandler';

const VALID_BODY = {
  module: 'norskprove' as const,
  scenarioId: 'np-b1b2-velferd-hjemmekontor',
  level: 'B1' as const,
  l1: 'uk' as const,
  persona: 'standard' as const,
  userText: 'Jeg bor i Oslo.',
  history: [],
  usedWords: []
};

const OK_MODEL_REPLY = {
  reply_norsk: 'Så fint! Hvor i Oslo bor du?',
  reply_l1: 'Чудово! В якому районі Осло ти живеш?',
  feedback: {
    status: 'ok',
    errors: [],
    praise_l1: 'Правильна фраза.',
    level_estimate: 'A2'
  },
  next_hints: []
};

describe('Stage 1 audit fixes', () => {
  let prevKey: string | undefined;
  let prevBase: string | undefined;

  beforeEach(() => {
    window.localStorage.clear();
    prevKey = process.env.GEMINI_API_KEY;
    prevBase = process.env.GEMINI_API_BASE_URL;
  });

  afterEach(() => {
    if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevKey;
    if (prevBase === undefined) delete process.env.GEMINI_API_BASE_URL;
    else process.env.GEMINI_API_BASE_URL = prevBase;
    vi.restoreAllMocks();
  });

  it('coachHandler sends x-goog-api-key header, accepts l1="uk", and skips thought parts', async () => {
    process.env.GEMINI_API_KEY = 'secret-header-key';
    const fetchSpy = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  { text: 'internal reasoning...', thought: true },
                  { text: JSON.stringify(OK_MODEL_REPLY) }
                ]
              }
            }
          ]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const handler = createCoachHandler({
      fetchImpl: fetchSpy as unknown as typeof globalThis.fetch
    });
    const res = await handler(
      new Request('http://localhost/api/coach', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(VALID_BODY)
      })
    );

    expect(res.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).not.toContain('key=');
    expect(url).not.toContain('secret-header-key');
    const headers = init.headers as Record<string, string>;
    expect(headers['x-goog-api-key']).toBe('secret-header-key');
    const sentPayload = JSON.parse(init.body as string);
    expect(sentPayload.systemInstruction.parts[0].text).toContain('Ukrainian');
    expect(sentPayload.contents[0].parts).toEqual([{ text: 'Jeg bor i Oslo.' }]);
  });

  it('resolveGeminiBaseUrl enforces HTTPS Google allowlist', () => {
    expect(resolveGeminiBaseUrl('')).toBe('https://generativelanguage.googleapis.com/v1beta');
    expect(resolveGeminiBaseUrl('https://aiplatform.eu.rep.googleapis.com/v1/')).toBe(
      'https://aiplatform.eu.rep.googleapis.com/v1'
    );
    expect(() => resolveGeminiBaseUrl('http://generativelanguage.googleapis.com/v1beta')).toThrow();
    expect(() => resolveGeminiBaseUrl('https://evil.example.com/v1')).toThrow();
    expect(() =>
      resolveGeminiBaseUrl('https://generativelanguage.googleapis.com.evil.com/v1')
    ).toThrow();
  });

  it('coachHandler blocks concurrent requests exceeding remaining quota', async () => {
    process.env.GEMINI_API_KEY = 'concurrency-key';
    let releaseFirst!: () => void;
    const firstStarted = new Promise<void>((resolve) => {
      // resolved inside mock fetch
      void resolve;
    });
    void firstStarted;

    let markStarted!: () => void;
    const startedPromise = new Promise<void>((resolve) => {
      markStarted = resolve;
    });

    const slowFetch = vi.fn().mockImplementation(async () => {
      markStarted();
      await new Promise<void>((resolve) => {
        releaseFirst = resolve;
      });
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: JSON.stringify(OK_MODEL_REPLY) }] } }]
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    const handler = createCoachHandler({
      authEnabled: () => true,
      getUser: async () => ({ id: 'user-race' }),
      quota: async () => ({ allowed: true, used: 19, limit: 20, plan: 'free' }),
      countCall: async () => {},
      getOrCreateSession: async () => ({
        id: 's1',
        user_id: 'user-race',
        module: 'norskprove',
        scenario_id: VALID_BODY.scenarioId,
        level: 'B1',
        started_at: new Date().toISOString()
      }),
      appendTurns: async () => {},
      fetchImpl: slowFetch as unknown as typeof globalThis.fetch
    });

    const req1 = handler(
      new Request('http://localhost/api/coach', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(VALID_BODY)
      })
    );
    await startedPromise;

    const res2 = await handler(
      new Request('http://localhost/api/coach', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(VALID_BODY)
      })
    );
    expect(res2.status).toBe(402);

    releaseFirst();
    const res1 = await req1;
    expect(res1.status).toBe(200);
  });

  it('quota downgrades canceled or expired subscriptions to free', async () => {
    const makeClient = (subRow: Record<string, unknown> | null): QuotaAdminClientLike => ({
      from: vi.fn().mockImplementation((table: string) => {
        const builder: Record<string, unknown> = {};
        builder.select = vi.fn().mockReturnValue(builder);
        builder.eq = vi.fn().mockReturnValue(builder);
        builder.maybeSingle = vi.fn().mockResolvedValue({
          data: table === 'subscriptions' ? subRow : { ai_calls: 20 },
          error: null
        });
        return builder;
      }) as unknown as QuotaAdminClientLike['from'],
      rpc: vi.fn() as unknown as QuotaAdminClientLike['rpc']
    });

    const now = new Date('2026-12-20T12:00:00Z');
    const canceled = await checkAiQuota('u1', {
      getAdminClient: () => makeClient({ plan: 'monthly', status: 'canceled', current_period_end: null }),
      now
    });
    expect(canceled.plan).toBe('free');
    expect(canceled.allowed).toBe(false);

    const expired = await checkAiQuota('u2', {
      getAdminClient: () =>
        makeClient({
          plan: 'exam_pass_90d',
          status: 'active',
          current_period_end: '2026-12-19T00:00:00Z'
        }),
      now
    });
    expect(expired.plan).toBe('free');
    expect(expired.allowed).toBe(false);

    const activeFuture = await checkAiQuota('u3', {
      getAdminClient: () =>
        makeClient({
          plan: 'monthly',
          status: 'active',
          current_period_end: '2027-01-20T00:00:00Z'
        }),
      now
    });
    expect(activeFuture.plan).toBe('monthly');
    expect(activeFuture.allowed).toBe(true);
  });

  it('voiceLabTranscribe enforces rate limit (429) and oversized Content-Length (413)', async () => {
    const handler = createTranscribeHandler({
      enabled: () => true,
      getModels: () => ['gemini-3.8-flash'],
      getApiKey: () => 'fake-key',
      rateLimit: createRateLimiter({ max: 1, windowMs: 60_000 })
    });

    const tooLarge = await handler(
      new Request('http://localhost/api/lab/transcribe', {
        method: 'POST',
        headers: {
          'content-length': String(12 * 1024 * 1024),
          'x-forwarded-for': '198.51.100.1'
        }
      })
    );
    expect(tooLarge.status).toBe(413);

    const limited = await handler(
      new Request('http://localhost/api/lab/transcribe', {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.1' }
      })
    );
    expect(limited.status).toBe(429);
  });

  it('sessionsCurrentHandler enforces rate limit when Request is passed', async () => {
    const handler = createCurrentSessionHandler({
      authEnabled: () => false,
      rateLimit: createRateLimiter({ max: 1, windowMs: 60_000 })
    });
    const r1 = await handler(
      new Request('http://localhost/api/sessions/current', {
        headers: { 'x-real-ip': '203.0.113.7' }
      })
    );
    expect(r1.status).toBe(204);
    const r2 = await handler(
      new Request('http://localhost/api/sessions/current', {
        headers: { 'x-real-ip': '203.0.113.7' }
      })
    );
    expect(r2.status).toBe(429);
  });

  it('tokens.css keeps light ink for dark + high-contrast mode', () => {
    const css = fs.readFileSync(path.resolve('src/styles/tokens.css'), 'utf8');
    expect(css).toContain(':root[data-theme="dark"][data-contrast="true"]');
    expect(css).toContain(':root:not([data-theme="dark"])[data-contrast="true"]');
    const darkContrastBlock = css.slice(css.indexOf(':root[data-theme="dark"][data-contrast="true"]'));
    expect(darkContrastBlock).toContain('--ink: #ffffff;');
    expect(darkContrastBlock).not.toContain('--ink: #000a14;');
  });

  it('honest UI metrics: unknown topic returns 0, uttale is null without audio, new user progress is 0', () => {
    expect(countScenariosForTopic('nonexistent-topic', 'B1')).toBe(0);
    expect(computePathProgressPercent(0, 300, 0)).toBe(0);
    expect(computePathProgressPercent(150, 300, 5)).toBe(50);

    const scoresNoAudio = calculatePracticeScores(
      [{ status: 'ok', errors: [], praise_l1: 'Bra', level_estimate: 'B1' }],
      2,
      4
    );
    expect(scoresNoAudio.uttale).toBeNull();

    const scoresWithAudio = calculatePracticeScores(
      [{ status: 'ok', errors: [], praise_l1: 'Bra', level_estimate: 'B1' }],
      2,
      4,
      { hasAudioInput: true }
    );
    expect(scoresWithAudio.uttale).toBe('B1');
  });

  it('addWordToDeck persists to both norsklive_words and norsklive_glossary', () => {
    expect(addWordToDeck('sykehus', 'sykehus', 'больница')).toBe(true);
    expect(addWordToDeck('sykehus', 'sykehus', 'больница')).toBe(true);

    const progress = readWordsProgress();
    expect(progress.cards['sykehus']).toBeDefined();

    const glossary = JSON.parse(window.localStorage.getItem('norsklive_glossary') || '[]');
    expect(glossary).toEqual([{ word: 'sykehus', translation: 'больница' }]);
  });
});
