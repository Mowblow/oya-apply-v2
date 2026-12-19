import type { HTMLAttributes, ReactNode } from 'react';

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  animate?: boolean;
  delayMs?: number;
}

export function Card({
  children,
  animate = false,
  delayMs = 0,
  className = '',
  style,
  ...props
}: CardProps) {
  return (
    <div
      className={`flex flex-col gap-4 rounded-[24px] border border-[var(--border)] bg-[var(--card)] p-[clamp(18px,2vw,28px)] ${
        animate ? 'oa-rise' : ''
      } ${className}`.trim()}
      style={animate ? { ['--oa-delay' as string]: `${delayMs}ms`, ...style } : style}
      {...props}
    >
      {children}
    </div>
  );
}

export function CardTitle({
  children,
  id,
  className = '',
  as: Tag = 'h2',
}: {
  children: ReactNode;
  id?: string;
  className?: string;
  as?: 'h2' | 'h3' | 'h4';
}) {
  return (
    <Tag
      id={id}
      className={`m-0 font-heading text-[22px] leading-[1.2] text-[var(--text)] ${className}`.trim()}
    >
      {children}
    </Tag>
  );
}
