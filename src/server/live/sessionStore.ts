export interface LiveSessionRecord {
  authToken: string;
  expiresAt: number;
  userId?: string;
}

const MAX_SESSIONS = 500;
const sessions = new Map<string, LiveSessionRecord>();

function pruneExpired(now: number): void {
  for (const [id, rec] of sessions.entries()) {
    if (rec.expiresAt <= now) {
      sessions.delete(id);
    }
  }
}

export function setLiveSession(
  interactionId: string,
  record: LiveSessionRecord,
  now: number = Date.now()
): void {
  pruneExpired(now);
  while (sessions.size >= MAX_SESSIONS) {
    const oldestKey = sessions.keys().next().value;
    if (!oldestKey) break;
    sessions.delete(oldestKey);
  }
  sessions.set(interactionId, record);
}

export function getLiveSession(
  interactionId: string,
  now: number = Date.now()
): LiveSessionRecord | null {
  const record = sessions.get(interactionId);
  if (!record) return null;
  if (record.expiresAt <= now) {
    sessions.delete(interactionId);
    return null;
  }
  return record;
}

export function deleteLiveSession(interactionId: string): void {
  sessions.delete(interactionId);
}

export function clearLiveSessions(): void {
  sessions.clear();
}
