import type { FeedbackType } from '../types.ts';

export const APP_VERSION = '1.0.0';
export const FEEDBACK_MESSAGE_MAX = 2000;
export const FEEDBACK_SCREENSHOT_MAX_BYTES = 440_000;

export const FEEDBACK_TYPE_OPTIONS: Array<{
  value: FeedbackType;
  label: string;
}> = [
  { value: 'bug', label: 'Bug' },
  { value: 'complaint', label: 'Complaint' },
  { value: 'idea', label: 'Idea' },
  { value: 'question', label: 'Question' },
];

export function isSafeScreenshotDataUrl(val: unknown): val is string {
  if (typeof val !== 'string') return false;
  if (val.length === 0 || val.length > FEEDBACK_SCREENSHOT_MAX_BYTES) return false;
  return /^data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+$/i.test(val);
}

export function detectDeviceAndBrowser(userAgent?: string, viewportWidth?: number): string {
  const ua =
    typeof userAgent === 'string'
      ? userAgent
      : typeof navigator !== 'undefined'
        ? navigator.userAgent || ''
        : '';

  let os = 'Desktop';
  if (/iPhone/i.test(ua)) os = 'iPhone';
  else if (/iPad/i.test(ua)) os = 'iPad';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'Mac';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Linux/i.test(ua)) os = 'Linux';

  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
  else if (/SamsungBrowser\//i.test(ua)) browser = 'Samsung Internet';
  else if (/CriOS\//i.test(ua) || (/Chrome\//i.test(ua) && !/Edg\//i.test(ua))) browser = 'Chrome';
  else if (/FxiOS\/|Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';

  const width =
    typeof viewportWidth === 'number' && Number.isFinite(viewportWidth)
      ? Math.round(viewportWidth)
      : typeof window !== 'undefined'
        ? Math.round(window.innerWidth)
        : null;

  const base = `${os} · ${browser}`;
  return (width ? `${base} (${width}px)` : base).slice(0, 160);
}

export function validateFeedbackInput(params: {
  type: unknown;
  message: string;
  screenshotDataUrl?: string | null;
}):
  | {
      ok: true;
      type: FeedbackType;
      message: string;
      screenshotDataUrl: string | null;
    }
  | { ok: false; error: string } {
  const { type, message, screenshotDataUrl } = params;
  if (type !== 'bug' && type !== 'complaint' && type !== 'idea' && type !== 'question') {
    return { ok: false, error: 'Choose what kind of feedback this is.' };
  }
  const trimmed = (message || '').trim();
  if (!trimmed) {
    return { ok: false, error: 'Please write a short message before sending.' };
  }
  if (trimmed.length > FEEDBACK_MESSAGE_MAX) {
    return {
      ok: false,
      error: `Keep your message under ${FEEDBACK_MESSAGE_MAX} characters.`,
    };
  }

  let safeScreenshot: string | null = null;
  if (screenshotDataUrl) {
    if (!isSafeScreenshotDataUrl(screenshotDataUrl)) {
      return {
        ok: false,
        error: 'That screenshot could not be attached. Try a smaller PNG or JPG image.',
      };
    }
    safeScreenshot = screenshotDataUrl;
  }

  return {
    ok: true,
    type,
    message: trimmed,
    screenshotDataUrl: safeScreenshot,
  };
}

export function buildFeedbackMetadata(params: {
  userId: string;
  email: string;
  page: string;
  userAgent?: string;
  viewportWidth?: number;
}): {
  userId: string;
  email: string;
  page: string;
  device: string;
  appVersion: string;
} {
  return {
    userId: (params.userId || '').slice(0, 128),
    email: (params.email || '').slice(0, 200),
    page: (params.page || '/').slice(0, 120),
    device: detectDeviceAndBrowser(params.userAgent, params.viewportWidth),
    appVersion: APP_VERSION,
  };
}
