import { useState } from 'react';
import { ChevronLeft, Eye, EyeOff } from 'lucide-react';
import { validateEmailAuthInput, type EmailAuthMode } from '../lib/authHelpers';
import type { EffectiveTheme } from '../lib/theme';
import { LandingPage } from './LandingPage';
import { Logo } from './Logo';
import { ThemeToggle } from './ThemeToggle';

export type AuthScreenView = 'welcome' | EmailAuthMode;

interface WelcomeScreenProps {
  onGoogleSignIn: () => void;
  onEmailSignIn: (email: string, password: string) => Promise<void>;
  onEmailSignUp: (fullName: string, email: string, password: string) => Promise<void>;
  onPasswordReset: (email: string) => Promise<void>;
  onEnterDemo: () => void;
  authLoading: boolean;
  authError: string | null;
  onClearAuthError: () => void;
  effectiveTheme: EffectiveTheme;
  onToggleTheme: () => void;
}

export function WelcomeScreen({
  onGoogleSignIn,
  onEmailSignIn,
  onEmailSignUp,
  onPasswordReset,
  onEnterDemo,
  authLoading,
  authError,
  onClearAuthError,
  effectiveTheme,
  onToggleTheme,
}: WelcomeScreenProps) {
  const [view, setView] = useState<AuthScreenView>('welcome');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [resetSentMessage, setResetSentMessage] = useState<string | null>(null);

  const switchView = (nextView: AuthScreenView) => {
    setView(nextView);
    setFormError(null);
    setResetSentMessage(null);
    onClearAuthError();
  };

  const displayError = formError || authError;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (authLoading || view === 'welcome') return;

    setResetSentMessage(null);
    onClearAuthError();

    const validationError = validateEmailAuthInput({
      mode: view,
      fullName,
      email,
      password,
      confirmPassword,
    });
    if (validationError) {
      setFormError(validationError);
      return;
    }

    setFormError(null);
    if (view === 'signin') {
      await onEmailSignIn(email.trim(), password);
    } else if (view === 'signup') {
      await onEmailSignUp(fullName.trim(), email.trim(), password);
    } else if (view === 'reset') {
      await onPasswordReset(email.trim());
      setResetSentMessage(`If an account exists for ${email.trim()}, a password reset link has been sent.`);
    }
  };

  const inputClass =
    'w-full min-h-[48px] rounded-[12px] border border-[var(--oya-border)] bg-[var(--oya-bg)] px-3.5 py-2.5 text-[16px] text-[var(--oya-text)] placeholder:text-[var(--oya-muted)] focus:outline-none focus:border-[#246eb9]';

  if (view !== 'welcome') {
    const title =
      view === 'signin'
        ? 'Sign in'
        : view === 'signup'
          ? 'Create an account'
          : 'Reset password';
    const subtitle =
      view === 'signin'
        ? 'Sign in with your email and password to view your saved deadlines.'
        : view === 'signup'
          ? 'Create your Oya Apply account to track deadlines and get email reminders.'
          : 'Enter your email and we will send you a link to set a new password.';

    return (
      <div className="min-h-dvh bg-[var(--oya-bg)] text-[var(--oya-text)] pb-12">
        <div className="w-full max-w-[430px] lg:max-w-md mx-auto px-5 pt-6">
          <header className="flex items-center justify-between gap-4 mb-6">
            <button
              type="button"
              onClick={() => switchView(view === 'reset' ? 'signin' : 'welcome')}
              className="min-h-[44px] inline-flex items-center gap-1 text-[var(--oya-text)] font-heading text-[16px] -ml-1 pr-3"
            >
              <ChevronLeft className="w-5 h-5" aria-hidden="true" />
              <span>{view === 'reset' ? 'Sign in' : 'Welcome'}</span>
            </button>
            <ThemeToggle effectiveTheme={effectiveTheme} onToggle={onToggleTheme} />
          </header>

          <main>
            <div className="mb-5">
              <Logo size="auth" />
            </div>
            <h1 className="font-heading text-[32px] leading-tight text-[var(--oya-text)] mb-2">
              {title}
            </h1>
            <p className="text-[16px] text-[var(--oya-muted)] mb-6">
              {subtitle}
            </p>

            <form
              onSubmit={handleSubmit}
              noValidate
              className="bg-[var(--oya-surface)] rounded-[20px] p-4 border border-[var(--oya-border)] space-y-4"
            >
              {view === 'signup' && (
                <div>
                  <label htmlFor="auth-fullname" className="block font-heading text-[16px] text-[var(--oya-text)] mb-1.5">
                    Full name
                  </label>
                  <input
                    id="auth-fullname"
                    type="text"
                    autoComplete="name"
                    required
                    value={fullName}
                    onChange={(e) => {
                      setFullName(e.target.value);
                      if (formError) setFormError(null);
                    }}
                    placeholder="Ola Adeyemi"
                    className={inputClass}
                  />
                </div>
              )}

              <div>
                <label htmlFor="auth-email" className="block font-heading text-[16px] text-[var(--oya-text)] mb-1.5">
                  Email
                </label>
                <input
                  id="auth-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (formError) setFormError(null);
                  }}
                  placeholder="ola@example.com"
                  className={inputClass}
                />
              </div>

              {view !== 'reset' && (
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <label htmlFor="auth-password" className="font-heading text-[16px] text-[var(--oya-text)]">
                      Password
                    </label>
                    {view === 'signin' && (
                      <button
                        type="button"
                        onClick={() => switchView('reset')}
                        className="min-h-[44px] text-[15px] text-[#246eb9] dark:text-[#68aef5] underline underline-offset-4 px-1"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete={view === 'signup' ? 'new-password' : 'current-password'}
                      required
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        if (formError) setFormError(null);
                      }}
                      placeholder={view === 'signup' ? 'At least 6 characters' : 'Enter your password'}
                      className={`${inputClass} pr-12`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-1 top-1/2 -translate-y-1/2 w-11 h-11 flex items-center justify-center text-[var(--oya-muted)] hover:text-[var(--oya-text)]"
                    >
                      {showPassword ? (
                        <EyeOff className="w-5 h-5" aria-hidden="true" />
                      ) : (
                        <Eye className="w-5 h-5" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>
              )}

              {view === 'signup' && (
                <div>
                  <label htmlFor="auth-confirm-password" className="block font-heading text-[16px] text-[var(--oya-text)] mb-1.5">
                    Confirm password
                  </label>
                  <input
                    id="auth-confirm-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    required
                    value={confirmPassword}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      if (formError) setFormError(null);
                    }}
                    placeholder="Re-enter your password"
                    className={inputClass}
                  />
                </div>
              )}

              {displayError && (
                <div
                  role="alert"
                  className="rounded-[12px] bg-[var(--oya-bg)] border border-[#f06543] px-4 py-3 text-[16px] text-[var(--oya-text)]"
                >
                  {displayError}
                </div>
              )}

              {resetSentMessage && !displayError && (
                <div
                  role="status"
                  className="rounded-[12px] bg-[var(--oya-applied-bg)] text-[var(--oya-applied-text)] px-4 py-3 text-[16px]"
                >
                  {resetSentMessage}
                </div>
              )}

              <button
                type="submit"
                disabled={authLoading}
                className="w-full min-h-[52px] rounded-[12px] bg-[#246eb9] text-[#fdfffc] font-heading text-[16px] px-5 py-3 flex items-center justify-center hover:opacity-95 disabled:opacity-60"
              >
                {authLoading
                  ? view === 'signup'
                    ? 'Creating account...'
                    : view === 'reset'
                      ? 'Sending link...'
                      : 'Signing in...'
                  : view === 'signup'
                    ? 'Create account'
                    : view === 'reset'
                      ? 'Send reset link'
                      : 'Sign in'}
              </button>
            </form>

            <div className="mt-5 space-y-3">
              {view === 'signin' && (
                <button
                  type="button"
                  onClick={() => switchView('signup')}
                  className="w-full min-h-[48px] rounded-[12px] bg-[var(--oya-bg)] border border-[var(--oya-border)] text-[var(--oya-text)] font-heading text-[16px] px-5 py-2.5 hover:bg-[var(--oya-surface)]"
                >
                  New here? Create an account
                </button>
              )}

              {view === 'signup' && (
                <button
                  type="button"
                  onClick={() => switchView('signin')}
                  className="w-full min-h-[48px] rounded-[12px] bg-[var(--oya-bg)] border border-[var(--oya-border)] text-[var(--oya-text)] font-heading text-[16px] px-5 py-2.5 hover:bg-[var(--oya-surface)]"
                >
                  Already have an account? Sign in
                </button>
              )}

              {view !== 'reset' && (
                <>
                  <div className="flex items-center gap-3 py-1">
                    <span className="flex-1 h-px bg-[var(--oya-border)]" aria-hidden="true" />
                    <span className="text-[15px] text-[var(--oya-muted)]">or</span>
                    <span className="flex-1 h-px bg-[var(--oya-border)]" aria-hidden="true" />
                  </div>

                  <button
                    type="button"
                    onClick={onGoogleSignIn}
                    disabled={authLoading}
                    className="w-full min-h-[48px] rounded-[12px] bg-[var(--oya-bg)] border border-[var(--oya-border)] text-[var(--oya-text)] font-heading text-[16px] px-5 py-2.5 hover:bg-[var(--oya-surface)] disabled:opacity-60"
                  >
                    Continue with Google
                  </button>
                </>
              )}
            </div>
          </main>
        </div>
      </div>
    );
  }

  return (
    <LandingPage
      onGoogleSignIn={onGoogleSignIn}
      onCreateAccount={() => switchView('signup')}
      onSignIn={() => switchView('signin')}
      authLoading={authLoading}
      authError={authError}
      effectiveTheme={effectiveTheme}
      onToggleTheme={onToggleTheme}
    />
  );
}
