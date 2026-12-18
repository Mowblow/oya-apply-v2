import { Moon, Sun } from 'lucide-react';
import type { EffectiveTheme } from '../lib/theme';

interface ThemeToggleProps {
  effectiveTheme: EffectiveTheme;
  onToggle: () => void;
  showLabel?: boolean;
}

export function ThemeToggle({
  effectiveTheme,
  onToggle,
  showLabel = false,
}: ThemeToggleProps) {
  const isDark = effectiveTheme === 'dark';
  const label = isDark ? 'Switch to light mode' : 'Switch to dark mode';

  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={label}
      aria-pressed={isDark}
      className={`min-w-[44px] min-h-[44px] rounded-full bg-[var(--oya-surface)] border border-[var(--oya-border)] text-[var(--oya-text)] font-heading text-[15px] flex items-center justify-center gap-2 hover:border-[var(--oya-text)] transition-colors shrink-0 ${
        showLabel ? 'px-3.5' : 'w-11 h-11'
      }`}
    >
      {isDark ? (
        <Sun className="w-5 h-5" aria-hidden="true" />
      ) : (
        <Moon className="w-5 h-5" aria-hidden="true" />
      )}
      {showLabel && <span>{isDark ? 'Light' : 'Dark'}</span>}
    </button>
  );
}
