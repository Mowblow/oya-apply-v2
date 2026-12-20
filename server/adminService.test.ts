import test from 'node:test';
import assert from 'node:assert/strict';
import { requireAdminUser, validateFeedbackPatchBody } from './adminService.ts';

test('requireAdminUser rejects missing or malformed bearer tokens with 401', async () => {
  const resMissing = await requireAdminUser(undefined);
  assert.equal(resMissing.ok, false);
  if (!resMissing.ok) {
    assert.equal(resMissing.status, 401);
  }

  const resMalformed = await requireAdminUser('Token abc');
  assert.equal(resMalformed.ok, false);
  if (!resMalformed.ok) {
    assert.equal(resMalformed.status, 401);
  }
});

test('validateFeedbackPatchBody validates IDs, allowed statuses, and note length', () => {
  const badId = validateFeedbackPatchBody('../bad', { status: 'resolved' });
  assert.equal(badId.ok, false);

  const badStatus = validateFeedbackPatchBody('fb_123', { status: 'deleted' });
  assert.equal(badStatus.ok, false);

  const tooLongNote = validateFeedbackPatchBody('fb_123', {
    status: 'in_progress',
    adminNote: 'a'.repeat(2001),
  });
  assert.equal(tooLongNote.ok, false);

  const valid = validateFeedbackPatchBody('fb_123', {
    status: 'resolved',
    adminNote: '  Fixed in release 1.0.1  ',
  });
  assert.deepEqual(valid, {
    ok: true,
    feedbackId: 'fb_123',
    status: 'resolved',
    adminNote: 'Fixed in release 1.0.1',
  });
});
