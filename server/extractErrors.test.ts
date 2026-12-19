import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyExtractionError } from './extractErrors.ts';

test('classifyExtractionError detects payload too large errors', () => {
  const res = classifyExtractionError({ status: 413, message: 'Request payload size exceeds the limit' });
  assert.equal(res.status, 413);
  assert.match(res.userMessage, /too large/i);
});

test('classifyExtractionError detects rate limit errors with busy message', () => {
  const res = classifyExtractionError(new Error('429 RESOURCE_EXHAUSTED: Quota exceeded'));
  assert.equal(res.status, 429);
  assert.equal(res.userMessage, 'Our reading service is busy, try again in a minute');
});

test('classifyExtractionError detects 503 unavailable errors with busy message', () => {
  const resByStatus = classifyExtractionError({
    status: 503,
    message: 'This model is currently experiencing high demand.',
  });
  assert.equal(resByStatus.status, 503);
  assert.equal(resByStatus.userMessage, 'Our reading service is busy, try again in a minute');

  const resByText = classifyExtractionError(
    new Error('{"error":{"code":503,"status":"UNAVAILABLE","message":"overloaded"}}')
  );
  assert.equal(resByText.status, 503);
  assert.equal(resByText.userMessage, 'Our reading service is busy, try again in a minute');
});

test('classifyExtractionError detects unreadable image errors', () => {
  const res = classifyExtractionError(new Error('INVALID_ARGUMENT: Unable to process input image'));
  assert.equal(res.status, 400);
  assert.match(res.userMessage, /could not read the image/i);
});

test('classifyExtractionError preserves unknown error details instead of hiding them', () => {
  const res = classifyExtractionError(new Error('Upstream socket hang up'));
  assert.equal(res.status, 500);
  assert.match(res.userMessage, /Upstream socket hang up/);
});
