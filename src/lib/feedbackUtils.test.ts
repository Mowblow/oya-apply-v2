import test from 'node:test';
import assert from 'node:assert/strict';
import {
  APP_VERSION,
  buildFeedbackMetadata,
  detectDeviceAndBrowser,
  FEEDBACK_MESSAGE_MAX,
  isSafeScreenshotDataUrl,
  validateFeedbackInput,
} from './feedbackUtils.ts';

test('validateFeedbackInput enforces required message, 2000-char max, and screenshot format', () => {
  const emptyRes = validateFeedbackInput({ type: 'bug', message: '   ' });
  assert.equal(emptyRes.ok, false);

  const longRes = validateFeedbackInput({
    type: 'idea',
    message: 'x'.repeat(FEEDBACK_MESSAGE_MAX + 1),
  });
  assert.equal(longRes.ok, false);

  const badImgRes = validateFeedbackInput({
    type: 'bug',
    message: 'Screenshot upload bug',
    screenshotDataUrl: 'javascript:alert(1)',
  });
  assert.equal(badImgRes.ok, false);

  const goodRes = validateFeedbackInput({
    type: 'question',
    message: '  How do reminders work?  ',
    screenshotDataUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
  });
  assert.deepEqual(goodRes, {
    ok: true,
    type: 'question',
    message: 'How do reminders work?',
    screenshotDataUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
  });
});

test('isSafeScreenshotDataUrl accepts valid image base64 URLs and rejects others', () => {
  assert.equal(isSafeScreenshotDataUrl('data:image/png;base64,iVBORw0KGgo='), true);
  assert.equal(isSafeScreenshotDataUrl('data:text/html;base64,PHNjcmlwdD4='), false);
  assert.equal(isSafeScreenshotDataUrl('https://example.com/a.png'), false);
});

test('detectDeviceAndBrowser and buildFeedbackMetadata format clean device/browser info', () => {
  const iphoneUa =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1';
  assert.equal(detectDeviceAndBrowser(iphoneUa, 390), 'iPhone · Safari (390px)');

  const meta = buildFeedbackMetadata({
    userId: 'u1',
    email: 'ada@example.com',
    page: '/profile',
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/131.0.0.0 Safari/537.36',
    viewportWidth: 1440,
  });
  assert.equal(meta.page, '/profile');
  assert.equal(meta.device, 'Mac · Chrome (1440px)');
  assert.equal(meta.appVersion, APP_VERSION);
});
