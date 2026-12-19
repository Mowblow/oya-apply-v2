import test from 'node:test';
import assert from 'node:assert/strict';
import {
  executeExtractionWithFallback,
  formatExtractionLogModel,
  GEMINI_MODEL,
  getGroqModelForInput,
  GROQ_TEXT_MODEL,
  GROQ_VISION_MODEL,
  parseAndValidateExtractionJson,
  resolveAiProvider,
} from './extractValidation.ts';

const VALID_JSON = JSON.stringify({
  isOpportunity: true,
  title: 'Bright Futures Scholarship',
  category: 'scholarship',
  organisation: 'Bright Futures Foundation',
  deadline: {
    date: '2026-12-31',
    time: '23:59',
    timezone: 'Africa/Lagos',
    sourceText: 'Deadline: 31 December 2026',
    confidence: 'high',
    reason: null,
  },
  opensOn: null,
  otherDates: [],
  benefits: ['₦500,000 yearly'],
  eligibility: ['Nigerian undergraduate'],
  skills: [],
  requirements: ['Academic transcript', 'CV'],
  applicationUrl: 'https://example.com/apply',
  missing: [],
});

test('resolveAiProvider defaults to groq and recognizes gemini case-insensitively', () => {
  assert.equal(resolveAiProvider(undefined), 'groq');
  assert.equal(resolveAiProvider(''), 'groq');
  assert.equal(resolveAiProvider('groq'), 'groq');
  assert.equal(resolveAiProvider('  GROQ  '), 'groq');
  assert.equal(resolveAiProvider('unknown'), 'groq');
  assert.equal(resolveAiProvider('gemini'), 'gemini');
  assert.equal(resolveAiProvider('  GEMINI '), 'gemini');
});

test('getGroqModelForInput picks text model for text/link and vision model for screenshots', () => {
  assert.equal(getGroqModelForInput('text'), GROQ_TEXT_MODEL);
  assert.equal(getGroqModelForInput('link'), GROQ_TEXT_MODEL);
  assert.equal(getGroqModelForInput('screenshot'), GROQ_VISION_MODEL);
});

test('formatExtractionLogModel includes provider and model within Firestore 100-char limit', () => {
  assert.equal(
    formatExtractionLogModel('groq', GROQ_TEXT_MODEL),
    `groq:${GROQ_TEXT_MODEL}`
  );
  assert.equal(
    formatExtractionLogModel('groq', GROQ_VISION_MODEL),
    `groq:${GROQ_VISION_MODEL}`
  );
  assert.equal(
    formatExtractionLogModel('gemini', GEMINI_MODEL),
    `gemini:${GEMINI_MODEL}`
  );
  assert.equal(formatExtractionLogModel('groq', 'x'.repeat(200)).length, 100);
});

test('parseAndValidateExtractionJson accepts valid JSON and markdown code fences', () => {
  const direct = parseAndValidateExtractionJson(VALID_JSON);
  assert.equal(direct.ok, true);
  if (direct.ok) {
    assert.equal(direct.value.title, 'Bright Futures Scholarship');
    assert.equal(direct.value.deadline.date, '2026-12-31');
  }

  const fenced = parseAndValidateExtractionJson('```json\n' + VALID_JSON + '\n```');
  assert.equal(fenced.ok, true);
});

test('parseAndValidateExtractionJson rejects invalid JSON and schema mismatches', () => {
  assert.equal(parseAndValidateExtractionJson('not json').ok, false);
  assert.equal(parseAndValidateExtractionJson('[]').ok, false);

  const badCategory = JSON.parse(VALID_JSON);
  badCategory.category = 'contest';
  assert.equal(parseAndValidateExtractionJson(JSON.stringify(badCategory)).ok, false);

  const badConfidence = JSON.parse(VALID_JSON);
  badConfidence.deadline.confidence = 'maybe';
  assert.equal(parseAndValidateExtractionJson(JSON.stringify(badConfidence)).ok, false);

  const badDate = JSON.parse(VALID_JSON);
  badDate.deadline.date = '31/12/2026';
  assert.equal(parseAndValidateExtractionJson(JSON.stringify(badDate)).ok, false);

  const badRequirements = JSON.parse(VALID_JSON);
  badRequirements.requirements = 'CV, Transcript';
  assert.equal(parseAndValidateExtractionJson(JSON.stringify(badRequirements)).ok, false);

  const missingIsOpp = JSON.parse(VALID_JSON);
  delete missingIsOpp.isOpportunity;
  assert.equal(parseAndValidateExtractionJson(JSON.stringify(missingIsOpp)).ok, false);
});

test('executeExtractionWithFallback uses Groq by default without calling Gemini', async () => {
  const calls: string[] = [];
  const res = await executeExtractionWithFallback({
    preferredProvider: 'groq',
    hasGroqKey: true,
    hasGeminiKey: true,
    groqModel: GROQ_TEXT_MODEL,
    geminiModel: GEMINI_MODEL,
    callProvider: async (provider, model) => {
      calls.push(`${provider}:${model}`);
      return VALID_JSON;
    },
  });

  assert.equal(res.ok, true);
  assert.deepEqual(calls, [`groq:${GROQ_TEXT_MODEL}`]);
  if (res.ok) {
    assert.equal(res.provider, 'groq');
    assert.equal(res.fallbackUsed, false);
  }
});

test('executeExtractionWithFallback retries once on invalid JSON and succeeds on second try', async () => {
  const calls: Array<{ provider: string; hadHint: boolean }> = [];
  const res = await executeExtractionWithFallback({
    preferredProvider: 'groq',
    hasGroqKey: true,
    hasGeminiKey: false,
    groqModel: GROQ_TEXT_MODEL,
    geminiModel: GEMINI_MODEL,
    callProvider: async (provider, _model, hint) => {
      calls.push({ provider, hadHint: Boolean(hint) });
      return calls.length === 1 ? '{"bad": true}' : VALID_JSON;
    },
  });

  assert.equal(res.ok, true);
  assert.deepEqual(calls, [
    { provider: 'groq', hadHint: false },
    { provider: 'groq', hadHint: true },
  ]);
});

test('executeExtractionWithFallback falls back once to Gemini on Groq rate limit or error', async () => {
  const calls: string[] = [];
  const res = await executeExtractionWithFallback({
    preferredProvider: 'groq',
    hasGroqKey: true,
    hasGeminiKey: true,
    groqModel: GROQ_TEXT_MODEL,
    geminiModel: GEMINI_MODEL,
    callProvider: async (provider, model) => {
      calls.push(`${provider}:${model}`);
      if (provider === 'groq') {
        const err = new Error('Rate limit reached') as Error & { status?: number };
        err.status = 429;
        throw err;
      }
      return VALID_JSON;
    },
  });

  assert.equal(res.ok, true);
  assert.deepEqual(calls, [`groq:${GROQ_TEXT_MODEL}`, `gemini:${GEMINI_MODEL}`]);
  if (res.ok) {
    assert.equal(res.provider, 'gemini');
    assert.equal(res.model, GEMINI_MODEL);
    assert.equal(res.fallbackUsed, true);
  }
});

test('executeExtractionWithFallback returns schema error after retry when no fallback key exists', async () => {
  let callCount = 0;
  const res = await executeExtractionWithFallback({
    preferredProvider: 'groq',
    hasGroqKey: true,
    hasGeminiKey: false,
    groqModel: GROQ_TEXT_MODEL,
    geminiModel: GEMINI_MODEL,
    callProvider: async () => {
      callCount += 1;
      return '{"title": 123}';
    },
  });

  assert.equal(callCount, 2);
  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.equal(res.kind, 'schema');
    assert.equal(res.provider, 'groq');
  }
});

test('executeExtractionWithFallback falls back to Gemini when GROQ_API_KEY is missing', async () => {
  const calls: string[] = [];
  const res = await executeExtractionWithFallback({
    preferredProvider: 'groq',
    hasGroqKey: false,
    hasGeminiKey: true,
    groqModel: GROQ_TEXT_MODEL,
    geminiModel: GEMINI_MODEL,
    callProvider: async (provider, model) => {
      calls.push(`${provider}:${model}`);
      return VALID_JSON;
    },
  });

  assert.equal(res.ok, true);
  assert.deepEqual(calls, [`gemini:${GEMINI_MODEL}`]);
});

test('executeExtractionWithFallback reports every attempt via onAttempt', async () => {
  const attempts: Array<{ provider: string; model: string; ok: boolean; fallbackUsed: boolean }> =
    [];
  const res = await executeExtractionWithFallback({
    preferredProvider: 'groq',
    hasGroqKey: true,
    hasGeminiKey: true,
    groqModel: GROQ_TEXT_MODEL,
    geminiModel: GEMINI_MODEL,
    callProvider: async (provider) => {
      if (provider === 'groq') {
        const err = new Error('rate limited') as Error & { status?: number };
        err.status = 429;
        throw err;
      }
      const err = new Error('Service unavailable') as Error & { status?: number };
      err.status = 503;
      throw err;
    },
    onAttempt: (info) => {
      attempts.push({
        provider: info.provider,
        model: info.model,
        ok: info.ok,
        fallbackUsed: info.fallbackUsed,
      });
    },
  });

  assert.equal(res.ok, false);
  assert.deepEqual(attempts, [
    { provider: 'groq', model: GROQ_TEXT_MODEL, ok: false, fallbackUsed: false },
    { provider: 'gemini', model: GEMINI_MODEL, ok: false, fallbackUsed: true },
  ]);
});

test('handleExtractRequest routes text, link, and screenshot through Groq without GEMINI_API_KEY', async () => {
  const { handleExtractRequest } = await import('./extract.ts');
  const prevProvider = process.env.AI_PROVIDER;
  const prevGroq = process.env.GROQ_API_KEY;
  const prevGemini = process.env.GEMINI_API_KEY;
  const prevFetch = globalThis.fetch;

  process.env.AI_PROVIDER = 'groq';
  process.env.GROQ_API_KEY = 'gsk_test_only';
  delete process.env.GEMINI_API_KEY;

  const groqRequests: Array<{ url: string; model: string; hasImage: boolean }> = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url === 'https://api.groq.com/openai/v1/chat/completions') {
      const body = JSON.parse(String(init?.body || '{}')) as {
        model: string;
        response_format?: { type: string };
        messages: Array<{ role: string; content: unknown }>;
      };
      assert.equal(body.response_format?.type, 'json_object');
      const userContent = body.messages[1]?.content;
      const hasImage =
        Array.isArray(userContent) &&
        userContent.some((part) => (part as { type?: string }).type === 'image_url');
      groqRequests.push({ url, model: body.model, hasImage });
      return new Response(
        JSON.stringify({ choices: [{ message: { content: VALID_JSON } }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.startsWith('https://opportunities.example.org/')) {
      return new Response(`<html><body><p>${'Scholarship details. '.repeat(25)}</p></body></html>`, {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      });
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  }) as typeof fetch;

  try {
    const textRes = await handleExtractRequest({
      inputType: 'text',
      text: 'Bright Futures Scholarship deadline 31 December 2026 for Nigerian undergraduates.',
    });
    assert.equal(textRes.status, 200);
    assert.equal(textRes.payload.ok, true);
    assert.equal(textRes.payload.provider, 'groq');
    assert.equal(textRes.payload.model, `groq:${GROQ_TEXT_MODEL}`);

    const linkRes = await handleExtractRequest({
      inputType: 'link',
      url: 'https://opportunities.example.org/bright-futures',
    });
    assert.equal(linkRes.status, 200);
    assert.equal(linkRes.payload.ok, true);
    assert.equal(linkRes.payload.provider, 'groq');
    assert.equal(linkRes.payload.model, `groq:${GROQ_TEXT_MODEL}`);

    const imgRes = await handleExtractRequest({
      inputType: 'screenshot',
      images: [{ mimeType: 'image/png', data: 'aGVsbG8=' }],
    });
    assert.equal(imgRes.status, 200);
    assert.equal(imgRes.payload.ok, true);
    assert.equal(imgRes.payload.provider, 'groq');
    assert.equal(imgRes.payload.model, `groq:${GROQ_VISION_MODEL}`);

    assert.deepEqual(groqRequests, [
      { url: 'https://api.groq.com/openai/v1/chat/completions', model: GROQ_TEXT_MODEL, hasImage: false },
      { url: 'https://api.groq.com/openai/v1/chat/completions', model: GROQ_TEXT_MODEL, hasImage: false },
      { url: 'https://api.groq.com/openai/v1/chat/completions', model: GROQ_VISION_MODEL, hasImage: true },
    ]);

    delete process.env.GROQ_API_KEY;
    const missingKeyRes = await handleExtractRequest({
      inputType: 'text',
      text: 'Bright Futures Scholarship deadline 31 December 2026 for Nigerian undergraduates.',
    });
    assert.equal(missingKeyRes.status, 500);
    assert.equal(missingKeyRes.payload.ok, false);
    assert.equal(missingKeyRes.payload.message, 'GROQ_API_KEY is not configured on the server.');
  } finally {
    globalThis.fetch = prevFetch;
    if (prevProvider === undefined) delete process.env.AI_PROVIDER;
    else process.env.AI_PROVIDER = prevProvider;
    if (prevGroq === undefined) delete process.env.GROQ_API_KEY;
    else process.env.GROQ_API_KEY = prevGroq;
    if (prevGemini === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevGemini;
  }
});
