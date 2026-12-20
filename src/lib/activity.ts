export const LAST_ACTIVE_INTERVAL_MS = 60 * 60 * 1000;

export function shouldUpdateLastActive(params: {
  lastActiveIso?: string | null;
  cachedTimestampMs?: number | null;
  nowMs?: number;
}): boolean {
  const nowMs = params.nowMs ?? Date.now();
  const profileMs =
    typeof params.lastActiveIso === 'string' && params.lastActiveIso
      ? Date.parse(params.lastActiveIso)
      : NaN;
  const cachedMs =
    typeof params.cachedTimestampMs === 'number' && Number.isFinite(params.cachedTimestampMs)
      ? params.cachedTimestampMs
      : NaN;

  let latestMs = NaN;
  if (!Number.isNaN(profileMs) && !Number.isNaN(cachedMs)) {
    latestMs = Math.max(profileMs, cachedMs);
  } else if (!Number.isNaN(profileMs)) {
    latestMs = profileMs;
  } else if (!Number.isNaN(cachedMs)) {
    latestMs = cachedMs;
  }

  if (Number.isNaN(latestMs)) return true;
  return nowMs - latestMs >= LAST_ACTIVE_INTERVAL_MS;
}

export function readCachedLastActiveMs(uid: string): number | null {
  if (typeof window === 'undefined' || !uid) return null;
  try {
    const raw = window.localStorage.getItem(`oya_last_active_${uid}`);
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

export function writeCachedLastActiveMs(uid: string, nowMs = Date.now()): void {
  if (typeof window === 'undefined' || !uid) return;
  try {
    window.localStorage.setItem(`oya_last_active_${uid}`, String(nowMs));
  } catch {
    // Ignore storage quota errors
  }
}
