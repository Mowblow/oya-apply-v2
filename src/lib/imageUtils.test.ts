import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyClientHttpFailure,
  computeResizedDimensions,
  extractBase64FromDataUrl,
} from './imageUtils.ts';

test('computeResizedDimensions keeps images <= 1600px unchanged', () => {
  assert.deepEqual(computeResizedDimensions(1080, 1600, 1600), { width: 1080, height: 1600 });
  assert.deepEqual(computeResizedDimensions(800, 600, 1600), { width: 800, height: 600 });
});

test('computeResizedDimensions scales portrait and landscape images to 1600px on the long side', () => {
  assert.deepEqual(computeResizedDimensions(1440, 3200, 1600), { width: 720, height: 1600 });
  assert.deepEqual(computeResizedDimensions(3200, 1600, 1600), { width: 1600, height: 800 });
});

test('extractBase64FromDataUrl extracts mimeType and base64 payload', () => {
  assert.deepEqual(extractBase64FromDataUrl('data:image/jpeg;base64,/9j/4AAQ'), {
    mimeType: 'image/jpeg',
    data: '/9j/4AAQ',
  });
});

test('classifyClientHttpFailure maps 413, 429, and 400 to clear reasons', () => {
  assert.match(classifyClientHttpFailure(413, 'PayloadTooLargeError'), /too large/i);
  assert.match(classifyClientHttpFailure(429, 'Too Many Requests'), /rate limit/i);
  assert.match(classifyClientHttpFailure(400, ''), /could not read/i);
});
