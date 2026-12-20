export const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash';
export const DEFAULT_GEMINI_FALLBACK_MODEL = 'gemini-3.6-flash';

const DISABLE_VALUES = new Set(['none', 'off', 'false']);

/** Resolves the ordered, deduplicated Gemini model chain (primary → optional fallback). */
export function resolveGeminiModelChain(
  env: Record<string, string | undefined> = process.env
): string[] {
  const primary = env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
  const rawFallback = env.GEMINI_FALLBACK_MODEL?.trim();

  if (rawFallback && DISABLE_VALUES.has(rawFallback.toLowerCase())) {
    return [primary];
  }

  const fallback =
    rawFallback && rawFallback.length > 0
      ? rawFallback
      : DEFAULT_GEMINI_FALLBACK_MODEL;

  return fallback === primary ? [primary] : [primary, fallback];
}

/** Returns true for client/auth/config errors that should not be retried on a fallback model. */
export function isNonRetriableGeminiError(err: unknown): boolean {
  if (!(err instanceof Error)) {
    return false;
  }
  return (
    err.message === 'gemini_http_400' ||
    err.message === 'gemini_http_401' ||
    err.message === 'gemini_http_403' ||
    err.message === 'gemini_invalid_base_url'
  );
}

/** Returns true for timeout or abort failures. */
export function isTimeoutOrAbortError(err: unknown): boolean {
  if (!(err instanceof Error)) {
    return false;
  }
  return (
    err.name === 'TimeoutError' ||
    err.name === 'AbortError' ||
    /timeout|aborted/i.test(err.message)
  );
}
