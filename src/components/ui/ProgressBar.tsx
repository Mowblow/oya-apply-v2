export interface ProgressBarProps {
  /** Current completed count or value. */
  value: number;
  /** Maximum count or value (defaults to 100). */
  max?: number;
  label?: string;
  tone?: 'jade' | 'tomato' | 'neutral';
  className?: string;
}

export function ProgressBar({
  value,
  max = 100,
  label,
  tone = 'jade',
  className = '',
}: ProgressBarProps) {
  const safeMax = max > 0 ? max : 100;
  const pct = Math.max(0, Math.min(100, (value / safeMax) * 100));

  const trackTone =
    tone === 'tomato' ? 'bg-[rgba(23,37,58,0.18)]' : 'bg-[var(--surface)]';
  const fillTone =
    tone === 'tomato'
      ? 'bg-[#17253a]'
      : tone === 'neutral'
        ? 'bg-[var(--text)]'
        : 'bg-[#4cb944]';

  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuenow={Math.round(value)}
      aria-valuemin={0}
      aria-valuemax={Math.round(safeMax)}
      className={`h-2 w-full overflow-hidden rounded-full ${trackTone} ${className}`.trim()}
    >
      <div
        className={`oa-grow h-full rounded-full ${fillTone}`}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

