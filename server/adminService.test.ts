import test from 'node:test';
import assert from 'node:assert/strict';
import { checkUserAdminInFirestore } from './authVerify.ts';
import {
  handleCheckAdminAccess,
  handleGetAdminDashboard,
  handlePatchAdminFeedback,
  requireAdminUser,
  validateFeedbackPatchBody,
  type AdminAuthDeps,
} from './adminService.ts';

function mockJsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

test('requireAdminUser rejects missing or malformed bearer tokens with 401 and no_token reason', async () => {
  const resMissing = await requireAdminUser(undefined);
  assert.equal(resMissing.ok, false);
  if (!resMissing.ok) {
    assert.equal(resMissing.status, 401);
    assert.equal(resMissing.reason, 'no_token');
  }

  const resMalformed = await requireAdminUser('Token abc');
  assert.equal(resMalformed.ok, false);
  if (!resMalformed.ok) {
    assert.equal(resMalformed.status, 401);
    assert.equal(resMalformed.reason, 'no_token');
  }
});

test('checkUserAdminInFirestore reports document_not_found, is_admin_missing_or_false, permission denied, server error, and true', async () => {
  const notFound = await checkUserAdminInFirestore('tok', 'uid1', async () =>
    mockJsonResponse(404, { error: { status: 'NOT_FOUND' } })
  );
  assert.equal(notFound.ok, false);
  if (!notFound.ok) {
    assert.equal(notFound.status, 403);
    assert.equal(notFound.reason, 'document_not_found');
  }

  const missingField = await checkUserAdminInFirestore('tok', 'uid1', async () =>
    mockJsonResponse(200, { fields: { email: { stringValue: 'a@b.com' } } })
  );
  assert.equal(missingField.ok, false);
  if (!missingField.ok) {
    assert.equal(missingField.status, 403);
    assert.equal(missingField.reason, 'is_admin_missing_or_false');
  }

  const falseField = await checkUserAdminInFirestore('tok', 'uid1', async () =>
    mockJsonResponse(200, { fields: { is_admin: { booleanValue: false } } })
  );
  assert.equal(falseField.ok, false);
  if (!falseField.ok) {
    assert.equal(falseField.status, 403);
    assert.equal(falseField.reason, 'is_admin_missing_or_false');
  }

  const stringTrueField = await checkUserAdminInFirestore('tok', 'uid1', async () =>
    mockJsonResponse(200, { fields: { is_admin: { stringValue: 'true' } } })
  );
  assert.equal(stringTrueField.ok, false);
  if (!stringTrueField.ok) {
    assert.equal(stringTrueField.status, 403);
    assert.equal(stringTrueField.reason, 'is_admin_missing_or_false');
  }

  const forbidden = await checkUserAdminInFirestore('tok', 'uid1', async () =>
    mockJsonResponse(403, { error: { message: 'Missing or insufficient permissions.' } })
  );
  assert.equal(forbidden.ok, false);
  if (!forbidden.ok) {
    assert.equal(forbidden.status, 403);
    assert.equal(forbidden.reason, 'firestore_permission_denied');
  }

  const serverErr = await checkUserAdminInFirestore('tok', 'uid1', async () =>
    mockJsonResponse(503, { error: { message: 'Unavailable' } })
  );
  assert.equal(serverErr.ok, false);
  if (!serverErr.ok) {
    assert.equal(serverErr.status, 500);
    assert.equal(serverErr.reason, 'server_error');
  }

  const allowed = await checkUserAdminInFirestore('tok', 'uid1', async () =>
    mockJsonResponse(200, { fields: { is_admin: { booleanValue: true } } })
  );
  assert.deepEqual(allowed, { ok: true });
});

test('handleCheckAdminAccess, handleGetAdminDashboard, and handlePatchAdminFeedback return 403 with clear reason on refusal', async () => {
  const deniedDeps: AdminAuthDeps = {
    verifyToken: async () => ({
      ok: true,
      user: { uid: 'u123', email: 'student@example.com', emailVerified: true, displayName: 'Student' },
    }),
    checkAdminDoc: async () => ({
      ok: false,
      status: 403,
      reason: 'is_admin_missing_or_false',
      message: 'User document users/u123: is_admin is false.',
    }),
  };

  const checkRes = await handleCheckAdminAccess('Bearer valid-tok', deniedDeps);
  assert.equal(checkRes.status, 403);
  assert.equal(checkRes.payload.ok, false);
  assert.equal(checkRes.payload.isAdmin, false);
  assert.equal(checkRes.payload.reason, 'is_admin_missing_or_false');

  const dashRes = await handleGetAdminDashboard('Bearer valid-tok', 'Africa/Lagos', deniedDeps);
  assert.equal(dashRes.status, 403);
  assert.equal(dashRes.payload.reason, 'is_admin_missing_or_false');

  const patchRes = await handlePatchAdminFeedback(
    'Bearer valid-tok',
    'fb_1',
    { status: 'resolved' },
    deniedDeps
  );
  assert.equal(patchRes.status, 403);
  assert.equal(patchRes.payload.reason, 'is_admin_missing_or_false');
});

test('handleGetAdminDashboard distinguishes collection 403 from is_admin check refusal', async () => {
  const allowedDeps: AdminAuthDeps = {
    verifyToken: async () => ({
      ok: true,
      user: { uid: 'admin1', email: 'admin@example.com', emailVerified: true, displayName: 'Admin' },
    }),
    checkAdminDoc: async () => ({ ok: true }),
  };

  const checkOk = await handleCheckAdminAccess('Bearer admin-tok', allowedDeps);
  assert.equal(checkOk.status, 200);
  assert.equal(checkOk.payload.isAdmin, true);

  const dashForbidden = await handleGetAdminDashboard('Bearer admin-tok', 'Africa/Lagos', {
    ...allowedDeps,
    fetchCollections: async () => {
      const err = new Error('Firestore denied listing "users" (HTTP 403)') as Error & {
        status?: number;
      };
      err.status = 403;
      throw err;
    },
  });
  assert.equal(dashForbidden.status, 403);
  assert.equal(dashForbidden.payload.reason, 'firestore_collection_forbidden');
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

