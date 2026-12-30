import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatAdminDenyConsoleLabel,
  formatAdminDenyConsoleMessage,
  resolveAdminRouteDecision,
} from './adminAccess';

test('resolveAdminRouteDecision stays loading until authReady and server check return', () => {
  assert.equal(
    resolveAdminRouteDecision({
      authReady: false,
      hasUser: false,
      userUid: null,
      emailReady: false,
      adminAccess: { status: 'loading', uid: null },
      hasProfile: false,
    }),
    'loading'
  );

  assert.equal(
    resolveAdminRouteDecision({
      authReady: true,
      hasUser: true,
      userUid: 'u1',
      emailReady: true,
      adminAccess: { status: 'loading', uid: 'u1' },
      hasProfile: true,
    }),
    'loading'
  );

  assert.equal(
    resolveAdminRouteDecision({
      authReady: true,
      hasUser: true,
      userUid: 'u1',
      emailReady: true,
      adminAccess: { status: 'allowed', uid: 'u2' },
      hasProfile: true,
    }),
    'loading'
  );

  assert.equal(
    resolveAdminRouteDecision({
      authReady: true,
      hasUser: true,
      userUid: 'u1',
      emailReady: true,
      adminAccess: { status: 'allowed', uid: 'u1' },
      hasProfile: false,
    }),
    'loading'
  );
});

test('resolveAdminRouteDecision returns denied when signed out or server refuses, and allowed when verified', () => {
  assert.equal(
    resolveAdminRouteDecision({
      authReady: true,
      hasUser: false,
      userUid: null,
      emailReady: false,
      adminAccess: { status: 'loading', uid: null },
      hasProfile: false,
    }),
    'denied'
  );

  assert.equal(
    resolveAdminRouteDecision({
      authReady: true,
      hasUser: true,
      userUid: 'u1',
      emailReady: true,
      adminAccess: {
        status: 'denied',
        uid: 'u1',
        reason: 'is_admin_missing_or_false',
        message: 'Field is_admin is false.',
      },
      hasProfile: true,
    }),
    'denied'
  );

  assert.equal(
    resolveAdminRouteDecision({
      authReady: true,
      hasUser: true,
      userUid: 'u1',
      emailReady: true,
      adminAccess: { status: 'allowed', uid: 'u1' },
      hasProfile: true,
    }),
    'allowed'
  );
});

test('formatAdminDenyConsoleLabel maps server reasons into clear diagnostic labels', () => {
  assert.equal(formatAdminDenyConsoleLabel('no_token'), 'no token');
  assert.equal(formatAdminDenyConsoleLabel('invalid_token'), 'no token');
  assert.equal(formatAdminDenyConsoleLabel('document_not_found'), 'document not found');
  assert.equal(
    formatAdminDenyConsoleLabel('is_admin_missing_or_false'),
    'is_admin missing or false'
  );
  assert.equal(formatAdminDenyConsoleLabel('server_error'), 'server error');
  assert.match(
    formatAdminDenyConsoleMessage('document_not_found', 'User doc missing'),
    /document not found.*User doc missing/
  );
});
