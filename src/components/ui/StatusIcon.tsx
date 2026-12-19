import { CheckIcon, XIcon } from './icons';

export type EligibilityStatus = 'meets' | 'unsure' | 'does_not_meet';

export function StatusIcon({
  status,
  className = '',
}: {
  status: EligibilityStatus;
  className?: string;
}) {
  if (status === 'meets') {
    return (
      <span
        aria-hidden="true"
        className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 border-[#4cb944] text-[#4cb944] ${className}`.trim()}
      >
        <CheckIcon className="h-4 w-4" strokeWidth={2.5} />
      </span>
    );
  }

  if (status === 'unsure') {
    return (
      <span
        aria-hidden="true"
        className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#f5ee9e] font-heading text-[18px] font-extrabold leading-none text-[#17253a] ${className}`.trim()}
      >
        ?
      </span>
    );
  }

  return (
    <span
      aria-hidden="true"
      className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 border-[var(--borderStrong)] text-[var(--text)] ${className}`.trim()}
    >
      <XIcon className="h-4 w-4" strokeWidth={2.5} />
    </span>
  );
}
