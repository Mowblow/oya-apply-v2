import type { EffectiveTheme } from '../lib/theme';
import { Logo } from './Logo';
import { ThemeToggle } from './ThemeToggle';
import { Button, Card } from './ui';

interface AdminAccessScreenProps {
  mode: 'loading' | 'denied';
  isSignedIn: boolean;
  effectiveTheme: EffectiveTheme;
  onToggleTheme: () => void;
  onBackToTracker: () => void;
  onRetry?: () => void;
}

export function AdminAccessScreen({
  mode,
  isSignedIn,
  effectiveTheme,
  onToggleTheme,
  onBackToTracker,
  onRetry,
}: AdminAccessScreenProps) {
  return (
    <div className="min-h-dvh bg-[var(--bg)] text-[var(--text)] flex flex-col">
      <header className="mx-auto flex w-full max-w-[960px] items-center justify-between px-5 py-5">
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            onBackToTracker();
          }}
          className="inline-flex min-h-[44px] items-center"
          aria-label="Oya Apply home"
        >
          <Logo size="auth" />
        </a>
        <ThemeToggle effectiveTheme={effectiveTheme} onToggle={onToggleTheme} />
      </header>

      <main className="mx-auto flex w-full max-w-[560px] flex-1 items-center justify-center px-5 pb-12">
        <Card className="w-full p-6 sm:p-8">
          {mode === 'loading' ? (
            <div className="space-y-3" aria-live="polite">
              <h1 className="m-0 font-heading text-[24px] font-extrabold leading-[1.2] text-[var(--text)]">
                Checking admin access…
              </h1>
              <p className="m-0 text-[16px] leading-[1.5] text-[var(--muted)]">
                Confirming your session and account permissions with the server.
              </p>
            </div>
          ) : (
            <div className="space-y-5" role="alert">
              <div className="space-y-2">
                <h1 className="m-0 font-heading text-[24px] font-extrabold leading-[1.2] text-[var(--text)]">
                  You don&apos;t have admin access
                </h1>
                <p className="m-0 text-[16px] leading-[1.5] text-[var(--muted)]">
                  Open your browser console to see the exact reason, or return to Oya Apply.
                </p>
              </div>
              <div className="flex flex-wrap gap-3 pt-1">
                <Button
                  type="button"
                  variant="primary"
                  onClick={onBackToTracker}
                  className="h-[52px] px-5"
                >
                  {isSignedIn ? 'Back to tracker' : 'Go to sign in'}
                </Button>
                {isSignedIn && onRetry && (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={onRetry}
                    className="h-[52px] px-5"
                  >
                    Try again
                  </Button>
                )}
              </div>
            </div>
          )}
        </Card>
      </main>
    </div>
  );
}
