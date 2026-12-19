import { useState } from 'react';
import type { EffectiveTheme } from '../lib/theme';
import { Logo } from './Logo';
import { ThemeToggle } from './ThemeToggle';

interface VerifyEmailScreenProps {
  email: string;
  effectiveTheme: EffectiveTheme;
  onToggleTheme: () => void;
  onCheckVerified: () => Promise<boolean>;
  onResendVerification: () => Promise<void>;
  onSignOut: () => Promise<void> | void;
}

export function VerifyEmailScreen({
  email,
  effectiveTheme,
  onToggleTheme,
  onCheckVerified,
  onResendVerification,
  onSignOut,
}: VerifyEmailScreenProps) {
  const [checking, setChecking] = useState(false);
  const [resending, setResending] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleCheck = async () => {
    if (checking) return;
    setChecking(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const verified = await onCheckVerified();
      if (!verified) {
        setErrorMessage('Not verified yet. Open the link in your email inbox, then tap again.');
      }
    } catch {
      setErrorMessage('Could not check verification status right now. Try again in a moment.');
    } finally {
      setChecking(false);
    }
  };

  const handleResend = async () => {
    if (resending) return;
    setResending(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await onResendVerification();
      setStatusMessage('Verification link sent. Check your inbox and spam folder.');
    } catch {
      setErrorMessage('Please wait a minute before requesting another email.');
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="min-h-dvh bg-[var(--oya-bg)] text-[var(--oya-text)] pb-12">
      <div className="w-full max-w-[430px] lg:max-w-xl mx-auto px-5 pt-6">
        <header className="flex items-center justify-between gap-4 mb-8">
          <Logo size="auth" />
          <ThemeToggle effectiveTheme={effectiveTheme} onToggle={onToggleTheme} />
        </header>

        <main className="bg-[var(--oya-surface)] rounded-[20px] p-5 border border-[var(--oya-border)] space-y-5">
          <div>
            <h1 className="font-heading text-[28px] leading-tight text-[var(--oya-text)] mb-2">
              Verify your email
            </h1>
            <p className="text-[16px] text-[var(--oya-muted)] leading-relaxed">
              We sent a verification link to{' '}
              <strong className="text-[var(--oya-text)] font-bold break-all">{email}</strong>.
              Open the link in your email so we know where to send your deadline reminders.
            </p>
          </div>

          {statusMessage && (
            <div
              role="status"
              className="rounded-[12px] bg-[var(--oya-applied-bg)] text-[var(--oya-applied-text)] px-4 py-3 text-[16px]"
            >
              {statusMessage}
            </div>
          )}

          {errorMessage && (
            <div
              role="alert"
              className="rounded-[12px] bg-[var(--oya-bg)] border border-[#f06543] px-4 py-3 text-[16px] text-[var(--oya-text)]"
            >
              {errorMessage}
            </div>
          )}

          <div className="space-y-3">
            <button
              type="button"
              onClick={handleCheck}
              disabled={checking}
              className="w-full min-h-[52px] rounded-[12px] bg-[#246eb9] text-[#fdfffc] font-heading text-[16px] px-5 py-3 flex items-center justify-center hover:opacity-95 disabled:opacity-60"
            >
              {checking ? 'Checking...' : "I've verified my email"}
            </button>

            <button
              type="button"
              onClick={handleResend}
              disabled={resending}
              className="w-full min-h-[48px] rounded-[12px] bg-[var(--oya-bg)] border border-[var(--oya-border)] text-[var(--oya-text)] font-heading text-[16px] px-5 py-2.5 hover:border-[var(--oya-text)] disabled:opacity-60"
            >
              {resending ? 'Sending...' : 'Resend verification email'}
            </button>

            <button
              type="button"
              onClick={onSignOut}
              className="w-full min-h-[44px] rounded-[12px] text-[var(--oya-muted)] font-heading text-[16px] px-5 py-2 hover:text-[var(--oya-text)]"
            >
              Use a different account
            </button>
          </div>
        </main>
      </div>
    </div>
  );
}
