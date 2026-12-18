export type EmailAuthMode = 'signin' | 'signup' | 'reset';

export function validateEmailAuthInput(input: {
  mode: EmailAuthMode;
  fullName?: string;
  email: string;
  password?: string;
  confirmPassword?: string;
}): string | null {
  const email = input.email.trim();
  const fullName = (input.fullName || '').trim();
  const password = input.password || '';
  const confirmPassword = input.confirmPassword || '';

  if (input.mode === 'signup' && !fullName) {
    return 'Please enter your full name.';
  }
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return 'Please enter a valid email address.';
  }
  if (input.mode === 'reset') {
    return null;
  }
  if (input.mode === 'signup') {
    if (password.length < 6) {
      return 'Password must be at least 6 characters.';
    }
    if (password !== confirmPassword) {
      return 'Passwords do not match. Please re-enter them.';
    }
  } else if (!password) {
    return 'Please enter your password.';
  }
  return null;
}

export function mapFirebaseAuthError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err || '');
  const codeMatch = raw.match(/\bauth\/[a-z0-9-]+\b/i);
  const code = codeMatch ? codeMatch[0].toLowerCase() : '';

  switch (code) {
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Try signing in instead.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Incorrect email or password. Double-check and try again.';
    case 'auth/too-many-requests':
      return 'Too many attempts right now. Wait a few minutes and try again.';
    case 'auth/operation-not-allowed':
      return 'Email sign-in is not turned on yet in Firebase Authentication. Enable Email/Password in Firebase Console under Authentication > Sign-in method.';
    case 'auth/popup-closed-by-user':
      return 'Sign-in window was closed. Tap Continue with Google to try again.';
    case 'auth/account-exists-with-different-credential':
      return 'An account already exists with this email using a different sign-in method.';
    case 'auth/network-request-failed':
      return 'Network error while reaching sign-in service. Check your connection and try again.';
    default:
      return 'Could not complete sign-in right now. Please try again or preview with sample posts.';
  }
}

export function isUserEmailReady(
  user: {
    emailVerified?: boolean;
    providerData?: Array<{ providerId?: string | null }>;
  } | null
): boolean {
  if (!user) return false;
  if (user.emailVerified) return true;
  return Boolean(user.providerData?.some((p) => p.providerId === 'google.com'));
}
