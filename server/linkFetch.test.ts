import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchLinkText, handleExtractRequest, isBotCheckPage } from './extract.ts';

const LONG_TEXT =
  'Bright Futures Scholarship 2026 for Nigerian undergraduates. Apply before 31 December 2026 with your academic transcript, CV, and personal statement. Full tuition and annual stipend provided. '.repeat(
    3
  );

test('isBotCheckPage detects bot-check phrases case-insensitively', () => {
  assert.equal(isBotCheckPage('Just a moment...'), true);
  assert.equal(isBotCheckPage('Please wait, checking your browser before accessing'), true);
  assert.equal(isBotCheckPage('Complete the CAPTCHA to continue'), true);
  assert.equal(isBotCheckPage('Error 1020: Access Denied'), true);
  assert.equal(isBotCheckPage(LONG_TEXT), false);
});

test('fetchLinkText sends Chrome headers, follows redirects, and returns direct metadata on 200', async () => {
  const prevFetch = globalThis.fetch;
  let capturedUrl = '';
  let capturedInit: RequestInit | undefined;

  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    capturedUrl = String(input);
    capturedInit = init;
    return new Response(`<html><body><p>${LONG_TEXT}</p></body></html>`, {
      status: 200,
      headers: { 'Content-Type': 'text/html' },
    });
  }) as typeof fetch;

  try {
    const res = await fetchLinkText('https://scholarsworld.ng/bright-futures');
    assert.equal(res.ok, true);
    assert.equal(res.method, 'direct');
    assert.equal(res.status, 200);
    assert.ok(res.textLength >= 300);
    assert.equal(capturedUrl, 'https://scholarsworld.ng/bright-futures');
    assert.equal(capturedInit?.redirect, 'follow');
    const headers = capturedInit?.headers as Record<string, string>;
    assert.match(headers['User-Agent'], /Chrome\//);
    assert.equal(headers.Accept, 'text/html,application/xhtml+xml');
    assert.equal(headers['Accept-Language'], 'en-NG,en;q=0.9');
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test('fetchLinkText falls back to r.jina.ai on non-200, short text, and bot-check pages', async () => {
  const prevFetch = globalThis.fetch;
  const scenarios: Array<{ label: string; directResponse: () => Response }> = [
    {
      label: '403 forbidden',
      directResponse: () => new Response('Forbidden', { status: 403 }),
    },
    {
      label: 'short html',
      directResponse: () =>
        new Response('<html><body><p>Loading...</p></body></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html' },
        }),
    },
    {
      label: 'bot check',
      directResponse: () =>
        new Response(
          `<html><body><p>Just a moment. ${'Checking your browser. '.repeat(20)}</p></body></html>`,
          { status: 200, headers: { 'Content-Type': 'text/html' } }
        ),
    },
  ];

  try {
    for (const s of scenarios) {
      const urls: string[] = [];
      globalThis.fetch = (async (input: string | URL | Request) => {
        const url = String(input);
        urls.push(url);
        if (url === 'https://scholarsworld.ng/post') {
          return s.directResponse();
        }
        if (url === 'https://r.jina.ai/https://scholarsworld.ng/post') {
          return new Response(LONG_TEXT, {
            status: 200,
            headers: { 'Content-Type': 'text/plain' },
          });
        }
        throw new Error(`Unexpected URL in ${s.label}: ${url}`);
      }) as typeof fetch;

      const res = await fetchLinkText('https://scholarsworld.ng/post');
      assert.equal(res.ok, true, s.label);
      assert.equal(res.method, 'reader', s.label);
      assert.equal(res.status, 200, s.label);
      assert.ok(res.textLength >= 300, s.label);
      assert.deepEqual(
        urls,
        ['https://scholarsworld.ng/post', 'https://r.jina.ai/https://scholarsworld.ng/post'],
        s.label
      );
    }
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test('fetchLinkText and handleExtractRequest keep fallback message when both direct and reader fail', async () => {
  const prevFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    if (url.startsWith('https://r.jina.ai/')) {
      return new Response('Bad gateway', { status: 502 });
    }
    return new Response('Forbidden', { status: 403 });
  }) as typeof fetch;

  try {
    const fetchRes = await fetchLinkText('https://scholarsworld.ng/blocked');
    assert.equal(fetchRes.ok, false);
    assert.equal(fetchRes.method, 'none');
    assert.equal(fetchRes.directStatus, 403);
    assert.equal(fetchRes.readerStatus, 502);
    assert.match(String(fetchRes.error), /direct=403/);
    assert.match(String(fetchRes.error), /reader=502/);

    const apiRes = await handleExtractRequest({
      inputType: 'link',
      url: 'https://scholarsworld.ng/blocked',
    });
    assert.equal(apiRes.status, 200);
    assert.equal(apiRes.payload.ok, false);
    assert.equal(apiRes.payload.fallbackToText, true);
    assert.equal(
      apiRes.payload.message,
      "We couldn't read enough text from that link. Please copy the post and paste it in the Text tab."
    );
  } finally {
    globalThis.fetch = prevFetch;
  }
});
