import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { XIcon } from './icons';

export interface FilterChipProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  active: boolean;
  children: ReactNode;
}

export function FilterChip({
  active,
  children,
  className = '',
  type = 'button',
  ...props
}: FilterChipProps) {
  return (
    <button
      type={type}
      aria-pressed={active}
      className={`inline-flex min-h-[44px] items-center justify-center rounded-full px-[18px] text-[16px] font-bold leading-none transition-colors duration-150 ${
        active
          ? 'border-[1.5px] border-[var(--text)] bg-[var(--text)] text-[var(--inv)]'
          : 'border-[1.5px] border-[var(--borderStrong)] bg-transparent text-[var(--text)] hover:bg-[var(--surface)]'
      } ${className}`.trim()}
      {...props}
    >
      {children}
    </button>
  );
}

export interface TagChipProps {
  children: ReactNode;
  onRemove?: () => void;
  removeLabel?: string;
  className?: string;
}

export function TagChip({
  children,
  onRemove,
  removeLabel,
  className = '',
}: TagChipProps) {
  const labelText = typeof children === 'string' ? children : '';
  return (
    <span
      className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] text-[15px] font-bold leading-none text-[var(--text)] ${
        onRemove ? 'pl-[14px] pr-1' : 'px-[14px]'
      } ${className}`.trim()}
    >
      <span>{children}</span>
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          aria-label={removeLabel ?? (labelText ? `Remove ${labelText}` : 'Remove')}
          className="relative inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--muted)] transition-colors duration-150 hover:bg-[var(--card)] hover:text-[var(--text)] after:absolute after:-inset-1.5 after:content-['']"
        >
          <XIcon className="h-4 w-4" />
        </button>
      )}
    </span>
  );
}
