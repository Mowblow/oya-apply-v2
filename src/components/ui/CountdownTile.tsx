import { CheckIcon } from './icons';

export type CountdownTileState = 'urgent' | 'normal' | 'closed' | 'applied';

export interface CountdownTileProps {
  state: CountdownTileState;
  /** Main value shown (e.g., "2", "12", "2d 22h", "Closed"). */
  value?: string | number;
  /** Label shown below (e.g., "days left", "12 Dec"). */
  label?: string;
  /** Accessible description for screen readers. */
  ariaLabel?: string;
  /** Square size class (defaults to 72px inside 68–76px spec range). */
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<CountdownTileProps['size']>, string> = {
  sm: 'h-[68px] w-[68px]',
  md: 'h-[72px] w-[72px]',
  lg: 'h-[76px] w-[76px]',
};

export function CountdownTile({
  state,
  value,
  label,
  ariaLabel,
  size = 'md',
  className = '',
}: CountdownTileProps) {
  const sizeClass = SIZE_CLASSES[size];

  if (state === 'applied') {
    return (
      <div
        aria-label={ariaLabel ?? 'Applied'}
        className={`flex shrink-0 items-center justify-center rounded-[14px] border-2 border-[#4cb944] text-[#4cb944] ${sizeClass} ${className}`.trim()}
      >
        <CheckIcon className="h-7 w-7" strokeWidth={3} />
      </div>
    );
  }

  const valueText = value != null ? String(value) : '';
  const isClock = valueText.includes(':');
  const isCompact = valueText.includes(' ') || valueText.length > 3;

  const toneClass =
    state === 'urgent'
      ? 'bg-[#f06543] text-[#17253a]'
      : state === 'closed'
        ? 'border-[1.5px] border-dashed border-[var(--borderStrong)] text-[var(--muted)]'
        : 'border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]';

  const numberClass =
    state === 'closed'
      ? 'font-heading text-[16px] leading-[1.1] whitespace-nowrap'
      : isClock
        ? 'font-heading text-[14px] leading-[1.1] whitespace-nowrap'
        : isCompact
          ? 'font-heading text-[17px] leading-[1.1] whitespace-nowrap'
          : 'font-heading text-[26px] leading-none whitespace-nowrap';

  return (
    <div
      aria-label={ariaLabel}
      className={`flex shrink-0 flex-col items-center justify-center gap-0.5 rounded-[14px] px-1 text-center tabular-nums ${sizeClass} ${toneClass} ${className}`.trim()}
    >
      <span className={numberClass}>{state === 'closed' ? valueText || 'Closed' : valueText}</span>
      {label && (
        <span className="whitespace-nowrap text-[13px] font-bold leading-[1.1]">{label}</span>
      )}
    </div>
  );
}
