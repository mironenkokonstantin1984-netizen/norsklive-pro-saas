export const DEFAULT_LIVE_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';
export const DEFAULT_LIVE_MODEL = 'gemini-live-1';
export const DEFAULT_LIVE_VOICE = 'Fola';
export const DEFAULT_LIVE_MAX_DURATION_SEC = 300;
export const MIN_LIVE_MAX_DURATION_SEC = 60;
export const MAX_LIVE_MAX_DURATION_SEC = 600;
export const INTERACTION_ID_REGEX = /^[A-Za-z0-9._-]{1,128}$/;

export function isLiveLabEnabled(): boolean {
  return process.env.LIVE_LAB_ENABLED === 'true';
}

export function getLiveModel(): string {
  const raw = process.env.GEMINI_LIVE_MODEL?.trim();
  return raw && raw.length > 0 ? raw : DEFAULT_LIVE_MODEL;
}

export function getLiveMaxDurationSec(): number {
  const raw = process.env.GEMINI_LIVE_MAX_DURATION_SEC?.trim();
  if (!raw) return DEFAULT_LIVE_MAX_DURATION_SEC;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return DEFAULT_LIVE_MAX_DURATION_SEC;
  return Math.min(
    MAX_LIVE_MAX_DURATION_SEC,
    Math.max(MIN_LIVE_MAX_DURATION_SEC, Math.floor(parsed))
  );
}

export function getLiveVoice(): string {
  const raw = process.env.GEMINI_LIVE_VOICE?.trim();
  return raw && raw.length > 0 ? raw : DEFAULT_LIVE_VOICE;
}

/** Validates an optional Gemini REST base URL against an explicit HTTPS Google allowlist. */
export function resolveLiveBaseUrl(rawOverride?: string): string {
  const candidate = rawOverride?.trim();
  if (!candidate) {
    return DEFAULT_LIVE_BASE_URL;
  }
  const parsed = new URL(candidate);
  const host = parsed.hostname.toLowerCase();
  const isAllowedHost =
    host === 'generativelanguage.googleapis.com' ||
    host === 'aiplatform.googleapis.com' ||
    host.endsWith('.googleapis.com');
  if (parsed.protocol !== 'https:' || !isAllowedHost || parsed.search || parsed.hash) {
    throw new Error('gemini_invalid_base_url');
  }
  return candidate.replace(/\/+$/, '');
}

/** Joins candidate response text parts while skipping internal reasoning (`thought: true`). */
export function extractGeminiReplyText(data: {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string; thought?: boolean }>;
    };
  }>;
}): string {
  const parts = data?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return '';
  return parts
    .filter((part) => !part?.thought && typeof part?.text === 'string')
    .map((part) => part.text as string)
    .join('');
}

/** Returns a short non-sensitive failure reason code (never includes keys or user speech). */
export function liveFailureReasonOf(err: unknown): string {
  if (err instanceof Error) {
    const msg = err.message.toLowerCase();
    if (err.name === 'TimeoutError' || msg.includes('timeout')) {
      return 'gemini_timeout';
    }
    if (err.message.startsWith('gemini_') || err.message.startsWith('live_')) {
      return err.message;
    }
    if (err.name === 'SyntaxError' || err.name === 'ZodError') {
      return 'invalid_model_output';
    }
  }
  return 'gemini_request_failed';
}
