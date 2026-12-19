import type { ReactNode } from 'react';

export function GuessedHighlight({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={`rounded-[6px] bg-[#f5ee9e] px-[6px] py-[1px] text-[#17253a] ${className}`.trim()}
    >
      {children}
    </span>
  );
}
