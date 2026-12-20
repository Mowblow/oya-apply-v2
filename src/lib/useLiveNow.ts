import { useEffect, useState } from 'react';

type Subscriber = {
  listener: () => void;
  needsSeconds: boolean;
};

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const SEVEN_DAYS_MS = 7 * DAY_MS;

const subscribers = new Set<Subscriber>();
let timerId: ReturnType<typeof setInterval> | null = null;
let currentCadenceMs: number | null = null;
let visibilityBound = false;

function getRequiredCadenceMs(): number | null {
  if (subscribers.size === 0) return null;
  for (const sub of subscribers) {
    if (sub.needsSeconds) return 1000;
  }
  return 60_000;
}

function stopTimer() {
  if (timerId !== null) {
    clearInterval(timerId);
    timerId = null;
  }
  currentCadenceMs = null;
}

function notifyAll() {
  for (const sub of subscribers) {
    sub.listener();
  }
}

function syncTimer() {
  if (typeof document !== 'undefined' && document.hidden) {
    stopTimer();
    return;
  }
  const desired = getRequiredCadenceMs();
  if (desired === null) {
    stopTimer();
    return;
  }
  if (timerId !== null && currentCadenceMs === desired) {
    return;
  }
  stopTimer();
  currentCadenceMs = desired;
  timerId = setInterval(() => {
    if (typeof document !== 'undefined' && document.hidden) {
      stopTimer();
      return;
    }
    notifyAll();
  }, desired);
}

function handleVisibilityChange() {
  if (typeof document === 'undefined') return;
  if (document.hidden) {
    stopTimer();
  } else {
    notifyAll();
    syncTimer();
  }
}

function bindVisibilityListener() {
  if (visibilityBound || typeof document === 'undefined') return;
  document.addEventListener('visibilitychange', handleVisibilityChange);
  visibilityBound = true;
}

function unbindVisibilityListenerIfIdle() {
  if (!visibilityBound || subscribers.size > 0 || typeof document === 'undefined') return;
  document.removeEventListener('visibilitychange', handleVisibilityChange);
  visibilityBound = false;
}

export function determineTimerCadence(
  deadlineIsos: Array<string | null | undefined>,
  nowMs: number
): 'second' | 'minute' {
  for (const iso of deadlineIsos) {
    if (!iso) continue;
    const dlMs = Date.parse(iso);
    if (Number.isNaN(dlMs)) continue;
    const diff = dlMs - nowMs;
    if (diff > 0 && diff <= SEVEN_DAYS_MS) {
      return 'second';
    }
  }
  return 'minute';
}

export function hasActiveCountdownWithinWeek(
  deadlineIsos: Array<string | null | undefined>,
  nowMs: number
): boolean {
  for (const iso of deadlineIsos) {
    if (!iso) continue;
    const dlMs = Date.parse(iso);
    if (Number.isNaN(dlMs)) continue;
    const diff = dlMs - nowMs;
    if (diff > 0 && diff <= SEVEN_DAYS_MS) return true;
  }
  return false;
}

/**
 * Single shared page-level live clock.
 * - Uses one shared interval across the whole page.
 * - Ticks every second when any deadline is 7 days or less away; otherwise every minute.
 * - Automatically pauses while document.hidden is true and refreshes immediately when visible again.
 */
export function useLiveNow(deadlineIsos: Array<string | null | undefined>): string {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const cadence = determineTimerCadence(deadlineIsos, nowMs);
  const needsSeconds = cadence === 'second';

  useEffect(() => {
    const sub: Subscriber = {
      listener: () => setNowMs(Date.now()),
      needsSeconds,
    };
    subscribers.add(sub);
    bindVisibilityListener();
    syncTimer();

    return () => {
      subscribers.delete(sub);
      syncTimer();
      unbindVisibilityListenerIfIdle();
    };
  }, [needsSeconds]);

  return new Date(nowMs).toISOString();
}
