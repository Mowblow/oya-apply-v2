import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  buildAddDraftFieldsFromShare,
  INSTALL_DISMISS_TTL_MS,
  isIOSSafariUserAgent,
  shouldShowChromeInstallBanner,
  shouldShowIOSInstallBanner,
} from './pwa.ts';

test('shouldShowChromeInstallBanner respects standalone mode and 7-day dismissal window', () => {
  const now = Date.parse('2026-12-20T12:00:00.000Z');

  assert.equal(
    shouldShowChromeInstallBanner({
      isStandalone: true,
      hasDeferredPrompt: true,
      dismissedAtMs: null,
      nowMs: now,
    }),
    false
  );

  assert.equal(
    shouldShowChromeInstallBanner({
      isStandalone: false,
      hasDeferredPrompt: false,
      dismissedAtMs: null,
      nowMs: now,
    }),
    false
  );

  assert.equal(
    shouldShowChromeInstallBanner({
      isStandalone: false,
      hasDeferredPrompt: true,
      dismissedAtMs: null,
      nowMs: now,
    }),
    true
  );

  // Dismissed 6 days ago -> still hidden
  assert.equal(
    shouldShowChromeInstallBanner({
      isStandalone: false,
      hasDeferredPrompt: true,
      dismissedAtMs: now - (INSTALL_DISMISS_TTL_MS - 1000),
      nowMs: now,
    }),
    false
  );

  // Dismissed 7+ days ago -> shown again
  assert.equal(
    shouldShowChromeInstallBanner({
      isStandalone: false,
      hasDeferredPrompt: true,
      dismissedAtMs: now - INSTALL_DISMISS_TTL_MS,
      nowMs: now,
    }),
    true
  );
});

test('isIOSSafariUserAgent & shouldShowIOSInstallBanner identify Safari on iOS and hide in standalone or after dismissal', () => {
  const safariIOS =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1';
  const chromeIOS =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/123.0.6312.52 Mobile/15E148 Safari/604.1';
  const androidChrome =
    'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Mobile Safari/537.36';

  assert.equal(isIOSSafariUserAgent(safariIOS), true);
  assert.equal(isIOSSafariUserAgent(chromeIOS), false);
  assert.equal(isIOSSafariUserAgent(androidChrome), false);

  assert.equal(
    shouldShowIOSInstallBanner({
      isStandalone: false,
      isIOSSafari: true,
      hasDeferredPrompt: false,
      dismissedOnce: false,
    }),
    true
  );

  assert.equal(
    shouldShowIOSInstallBanner({
      isStandalone: true,
      isIOSSafari: true,
      hasDeferredPrompt: false,
      dismissedOnce: false,
    }),
    false
  );

  assert.equal(
    shouldShowIOSInstallBanner({
      isStandalone: false,
      isIOSSafari: true,
      hasDeferredPrompt: false,
      dismissedOnce: true,
    }),
    false
  );
});

test('buildAddDraftFieldsFromShare routes links and messages cleanly', () => {
  assert.deepEqual(
    buildAddDraftFieldsFromShare({ url: 'https://example.org/apply' }),
    { tab: 'link', text: 'https://example.org/apply', url: 'https://example.org/apply' }
  );

  assert.deepEqual(
    buildAddDraftFieldsFromShare({
      title: 'Fellowship',
      text: 'Apply before 30 Dec',
      url: 'https://example.org/fellowship',
    }),
    {
      tab: 'text',
      text: 'Fellowship\nApply before 30 Dec\nhttps://example.org/fellowship',
      url: '',
    }
  );
});

test('manifest.webmanifest specifies required PWA and share_target configuration', () => {
  const manifest = JSON.parse(fs.readFileSync('public/manifest.webmanifest', 'utf8'));
  assert.equal(manifest.name, 'Oya Apply');
  assert.equal(manifest.short_name, 'Oya Apply');
  assert.equal(manifest.start_url, '/tracker');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.theme_color, '#246eb9');
  assert.equal(manifest.background_color, '#fdfffc');
  assert.ok(manifest.icons.some((i: { sizes: string; purpose: string }) => i.sizes === '192x192' && i.purpose === 'any'));
  assert.ok(manifest.icons.some((i: { sizes: string; purpose: string }) => i.sizes === '512x512' && i.purpose === 'any'));
  assert.ok(manifest.icons.some((i: { sizes: string; purpose: string }) => i.sizes === '512x512' && i.purpose === 'maskable'));
  assert.equal(manifest.share_target.action, '/share');
  assert.equal(manifest.share_target.method, 'POST');
  assert.equal(manifest.share_target.enctype, 'multipart/form-data');
  assert.equal(manifest.share_target.params.title, 'title');
  assert.equal(manifest.share_target.params.text, 'text');
  assert.equal(manifest.share_target.params.url, 'url');
  assert.ok(manifest.share_target.params.files[0].accept.includes('image/*'));
});
