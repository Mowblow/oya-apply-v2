import type {
  InputHTMLAttributes,
  LabelHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from 'react';
import { ChevronDownIcon, PlusIcon } from './icons';

const fieldControlClasses =
  'w-full min-w-0 max-w-full min-h-[52px] rounded-[12px] border-[1.5px] border-[var(--borderStrong)] bg-[var(--bg)] px-[14px] text-[17px] text-[var(--text)] placeholder:text-[var(--muted)] disabled:bg-[var(--surface)] disabled:text-[var(--muted)]';

export const fieldBaseClasses = `${fieldControlClasses} read-only:bg-[var(--surface)] read-only:text-[var(--muted)]`;

export function FieldGroup({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return <div className={`flex min-w-0 flex-col gap-2 ${className}`.trim()}>{children}</div>;
}

export function FieldLabel({ className = '', ...props }: LabelHTMLAttributes<HTMLLabelElement>) {
  return (
    <label
      className={`block text-[16px] font-bold leading-[1.3] text-[var(--text)] ${className}`.trim()}
      {...props}
    />
  );
}

export function Input({ className = '', ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={`${fieldBaseClasses} ${className}`.trim()} {...props} />;
}

export function Textarea({
  className = '',
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={`${fieldBaseClasses} py-3 ${className}`.trim()} {...props} />;
}

export function Select({
  className = '',
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className="relative w-full">
      <select
        className={`${fieldControlClasses} appearance-none pr-11 ${className}`.trim()}
        {...props}
      >
        {children}
      </select>
      <ChevronDownIcon className="pointer-events-none absolute right-[14px] top-1/2 h-5 w-5 -translate-y-1/2 text-[var(--muted)]" />
    </div>
  );
}

interface AddRowProps {
  value: string;
  onChange: (value: string) => void;
  onAdd: () => void;
  placeholder?: string;
  inputId?: string;
  inputAriaLabel?: string;
  addAriaLabel?: string;
  disabled?: boolean;
  className?: string;
}

export function AddRow({
  value,
  onChange,
  onAdd,
  placeholder,
  inputId,
  inputAriaLabel,
  addAriaLabel = 'Add',
  disabled = false,
  className = '',
}: AddRowProps) {
  return (
    <div className={`flex items-center gap-2 ${className}`.trim()}>
      <Input
        id={inputId}
        type="text"
        value={value}
        placeholder={placeholder}
        aria-label={inputAriaLabel}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            onAdd();
          }
        }}
      />
      <button
        type="button"
        onClick={onAdd}
        disabled={disabled}
        aria-label={addAriaLabel}
        className="oa-btn-outline inline-flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-[12px] disabled:opacity-60"
      >
        <PlusIcon className="h-5 w-5" />
      </button>
    </div>
  );
}
