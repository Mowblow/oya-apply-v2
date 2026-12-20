import { useEffect, useState } from 'react';
import type { SourceType } from '../types';

export const CHROME_INSTALL_DISMISSED_KEY = 'oya_pwa_chrome_dismissed_at';
export const IOS_INSTALL_DISMISSED_KEY = 'oya_pwa_ios_dismissed_v1';
export const INSTALL_DISMISS_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export interface PendingSharePayload {
  title: string;
  text: string;
  url: string;
  files: File[];
}

export function isIOSSafariUserAgent(userAgent: string, maxTouchPoints = 0): boolean {
  const ua = userAgent || '';
  const isIOSDevice =
    /iPad|iPhone|iPod/i.test(ua) || (/Macintosh/i.test(ua) && maxTouchPoints > 1);
  if (!isIOSDevice) return false;
  // Exclude third-party iOS browsers that cannot add PWAs cleanly like Safari
  const isThirdPartyIOSBrowser = /CriOS|FxiOS|EdgiOS|OPiOS|YaBrowser/i.test(ua);
  const hasSafariEngine = /Safari/i.test(ua) && /AppleWebKit/i.test(ua);
  return hasSafariEngine && !isThirdPartyIOSBrowser;
}

export function shouldShowChromeInstallBanner(params: {
  isStandalone: boolean;
  hasDeferredPrompt: boolean;
  dismissedAtMs: number | null;
  nowMs?: number;
}): boolean {
  if (params.isStandalone || !params.hasDeferredPrompt) return false;
  if (params.dismissedAtMs === null || Number.isNaN(params.dismissedAtMs)) return true;
  const nowMs = params.nowMs ?? Date.now();
  return nowMs - params.dismissedAtMs >= INSTALL_DISMISS_TTL_MS;
}

export function shouldShowIOSInstallBanner(params: {
  isStandalone: boolean;
  isIOSSafari: boolean;
  hasDeferredPrompt: boolean;
  dismissedOnce: boolean;
}): boolean {
  if (params.isStandalone || !params.isIOSSafari || params.hasDeferredPrompt) return false;
  return !params.dismissedOnce;
}

const SINGLE_URL_RE = /^https?:\/\/\S+$/i;

export function buildAddDraftFieldsFromShare(payload: {
  title?: string;
  text?: string;
  url?: string;
}): { tab: SourceType; text: string; url: string } {
  const title = (payload.title || '').trim();
  const text = (payload.text || '').trim();
  const url = (payload.url || '').trim();

  if (url && !text && !title) {
    return { tab: 'link', text: url, url };
  }
  if (!url && !title && SINGLE_URL_RE.test(text)) {
    return { tab: 'link', text, url: text };
  }

  const lines: string[] = [];
  for (const part of [title, text, url]) {
    if (!part) continue;
    if (!lines.some((existing) => existing === part || existing.includes(part))) {
      lines.push(part);
    }
  }
  const combined = lines.join('\n');
  if (SINGLE_URL_RE.test(combined)) {
    return { tab: 'link', text: combined, url: combined };
  }
  return { tab: 'text', text: combined, url: '' };
}

function readChromeDismissedAt(): number | null {
  try {
    const raw = localStorage.getItem(CHROME_INSTALL_DISMISSED_KEY);
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function readIOSDismissed(): boolean {
  try {
    return localStorage.getItem(IOS_INSTALL_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const mqStandalone =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches;
  const navStandalone =
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;
  return Boolean(mqStandalone || navStandalone);
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(
    null
  );
  const [isStandalone, setIsStandalone] = useState<boolean>(() => detectStandalone());
  const [isIOSSafari, setIsIOSSafari] = useState<boolean>(false);
  const [chromeDismissedAt, setChromeDismissedAt] = useState<number | null>(() =>
    readChromeDismissedAt()
  );
  const [iosDismissed, setIosDismissed] = useState<boolean>(() => readIOSDismissed());

  useEffect(() => {
    setIsStandalone(detectStandalone());
    setIsIOSSafari(
      isIOSSafariUserAgent(navigator.userAgent, navigator.maxTouchPoints || 0)
    );

    const mq =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(display-mode: standalone)')
        : null;
    const onDisplayModeChange = (e: MediaQueryListEvent) => {
      if (e.matches) setIsStandalone(true);
    };
    mq?.addEventListener('change', onDisplayModeChange);

    const onBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const onAppInstalled = () => {
      setIsStandalone(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    window.addEventListener('appinstalled', onAppInstalled);

    return () => {
      mq?.removeEventListener('change', onDisplayModeChange);
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  const triggerInstall = async (): Promise<boolean> => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsStandalone(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  const dismissChromeBanner = () => {
    const now = Date.now();
    setChromeDismissedAt(now);
    try {
      localStorage.setItem(CHROME_INSTALL_DISMISSED_KEY, String(now));
    } catch {
      // ignore storage failure
    }
  };

  const dismissIOSBanner = () => {
    setIosDismissed(true);
    try {
      localStorage.setItem(IOS_INSTALL_DISMISSED_KEY, '1');
    } catch {
      // ignore storage failure
    }
  };

  const showChromeBanner = shouldShowChromeInstallBanner({
    isStandalone,
    hasDeferredPrompt: Boolean(deferredPrompt),
    dismissedAtMs: chromeDismissedAt,
  });

  const showIOSBanner = shouldShowIOSInstallBanner({
    isStandalone,
    isIOSSafari,
    hasDeferredPrompt: Boolean(deferredPrompt),
    dismissedOnce: iosDismissed,
  });

  return {
    isStandalone,
    showChromeBanner,
    showIOSBanner,
    triggerInstall,
    dismissChromeBanner,
    dismissIOSBanner,
  };
}

const SHARE_DB_NAME = 'oya_share_target_db';
const SHARE_STORE_NAME = 'pending';
const SHARE_KEY = 'latest';

export async function consumePendingShareTarget(): Promise<PendingSharePayload | null> {
  if (typeof indexedDB === 'undefined') return null;
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(SHARE_DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(SHARE_STORE_NAME)) {
          db.createObjectStore(SHARE_STORE_NAME);
        }
      };
      req.onerror = () => resolve(null);
      req.onsuccess = () => {
        const db = req.result;
        try {
          const tx = db.transaction(SHARE_STORE_NAME, 'readwrite');
          const store = tx.objectStore(SHARE_STORE_NAME);
          const getReq = store.get(SHARE_KEY);
          getReq.onsuccess = () => {
            const val = getReq.result as
              | { title?: string; text?: string; url?: string; files?: File[] }
              | undefined;
            if (val) {
              store.delete(SHARE_KEY);
            }
            tx.oncomplete = () => db.close();
            if (!val) {
              resolve(null);
              return;
            }
            resolve({
              title: String(val.title || ''),
              text: String(val.text || ''),
              url: String(val.url || ''),
              files: Array.isArray(val.files) ? val.files : [],
            });
          };
          getReq.onerror = () => {
            db.close();
            resolve(null);
          };
        } catch {
          db.close();
          resolve(null);
        }
      };
    } catch {
      resolve(null);
    }
  });
}

export function registerServiceWorker(): void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
  });
}
