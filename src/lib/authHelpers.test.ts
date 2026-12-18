import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isUserEmailReady,
  mapFirebaseAuthError,
  validateEmailAuthInput,
} from './authHelpers';

test('validateEmailAuthInput validates signup, signin, and reset forms', () => {
  assert.equal(
    validateEmailAuthInput({
      mode: 'signup',
      fullName: '',
      email: 'ola@example.com',
      password: 'password1',
      confirmPassword: 'password1',
    }),
    'Please enter your full name.'
  );
  assert.equal(
    validateEmailAuthInput({
      mode: 'signup',
      fullName: 'Ola Adeyemi',
      email: 'bad-email',
      password: 'password1',
      confirmPassword: 'password1',
    }),
    'Please enter a valid email address.'
  );
  assert.equal(
    validateEmailAuthInput({
      mode: 'signup',
      fullName: 'Ola Adeyemi',
      email: 'ola@example.com',
      password: '123',
      confirmPassword: '123',
    }),
    'Password must be at least 6 characters.'
  );
  assert.equal(
    validateEmailAuthInput({
      mode: 'signup',
      fullName: 'Ola Adeyemi',
      email: 'ola@example.com',
      password: 'password1',
      confirmPassword: 'password2',
    }),
    'Passwords do not match. Please re-enter them.'
  );
  assert.equal(
    validateEmailAuthInput({
      mode: 'signup',
      fullName: 'Ola Adeyemi',
      email: 'ola@example.com',
      password: 'password1',
      confirmPassword: 'password1',
    }),
    null
  );
  assert.equal(
    validateEmailAuthInput({
      mode: 'signin',
      email: 'ola@example.com',
      password: '',
    }),
    'Please enter your password.'
  );
  assert.equal(
    validateEmailAuthInput({
      mode: 'reset',
      email: 'ola@example.com',
    }),
    null
  );
});

test('mapFirebaseAuthError maps common Firebase Auth codes clearly', () => {
  assert.match(
    mapFirebaseAuthError(new Error('Firebase: Error (auth/email-already-in-use).')),
    /already exists/
  );
  assert.match(
    mapFirebaseAuthError(new Error('Firebase: Error (auth/invalid-credential).')),
    /Incorrect email or password/
  );
  assert.match(
    mapFirebaseAuthError(new Error('Firebase: Error (auth/operation-not-allowed).')),
    /Enable Email\/Password/
  );
});

test('isUserEmailReady requires verified email for password accounts and accepts Google accounts', () => {
  assert.equal(isUserEmailReady(null), false);
  assert.equal(
    isUserEmailReady({ emailVerified: false, providerData: [{ providerId: 'password' }] }),
    false
  );
  assert.equal(
    isUserEmailReady({ emailVerified: true, providerData: [{ providerId: 'password' }] }),
    true
  );
  assert.equal(
    isUserEmailReady({ emailVerified: false, providerData: [{ providerId: 'google.com' }] }),
    true
  );
});
