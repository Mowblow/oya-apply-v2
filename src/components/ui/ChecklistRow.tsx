import type { ReactNode } from 'react';
import { CheckIcon } from './icons';

export interface ChecklistRowProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: ReactNode;
  detail?: ReactNode;
  /** Strikethrough + muted label text when checked (used on Detail screen). */
  strikethroughWhenDone?: boolean;
  disabled?: boolean;
  className?: string;
}

export function ChecklistRow({
  checked,
  onChange,
  label,
  detail,
  strikethroughWhenDone = false,
  disabled = false,
  className = '',
}: ChecklistRowProps) {
  return (
    <label
      className={`flex min-h-[52px] cursor-pointer items-center gap-3 rounded-[14px] border border-[var(--border)] bg-[var(--card)] px-[14px] py-3 transition-colors duration-150 has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-[var(--text)] ${
        disabled ? 'cursor-not-allowed opacity-60' : 'hover:border-[var(--borderStrong)]'
      } ${className}`.trim()}
    >
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="sr-only"
      />
      <span
        aria-hidden="true"
        className={`inline-flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-[8px] transition-colors duration-150 ${
          checked
            ? 'bg-[#4cb944] text-[#17253a]'
            : 'border-2 border-[var(--borderStrong)] bg-transparent'
        }`}
      >
        {checked && <CheckIcon className="h-4 w-4" strokeWidth={3} />}
      </span>
      <span className="min-w-0 flex-1">
        <span
          className={`block text-[17px] leading-[1.35] ${
            checked && strikethroughWhenDone
              ? 'text-[var(--muted)] line-through'
              : 'text-[var(--text)]'
          }`}
        >
          {label}
        </span>
        {detail && (
          <span className="mt-0.5 block text-[14px] leading-[1.35] text-[var(--muted)]">
            {detail}
          </span>
        )}
      </span>
    </label>
  );
}
