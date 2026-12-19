import type { ReactNode } from 'react';

interface SwooshProps {
  width?: string;
  left?: string;
  bottom?: string;
  className?: string;
}

/** Signature jade hand-drawn underline used under one word of each page H1. */
export function Swoosh({
  width = '96%',
  left = '0',
  bottom = '-0.14em',
  className = 'oa-swoosh-draw',
}: SwooshProps) {
  return (
    <svg
      viewBox="0 0 200 12"
      preserveAspectRatio="none"
      aria-hidden="true"
      className="pointer-events-none absolute h-[0.2em]"
      style={{ left, bottom, width }}
    >
      <path
        d="M3 9 C 60 3, 140 2, 197 5"
        pathLength={1}
        stroke="#4cb944"
        strokeWidth="5"
        vectorEffect="non-scaling-stroke"
        fill="none"
        strokeLinecap="round"
        className={className}
      />
    </svg>
  );
}

export function SwooshWord({
  children,
  width = '96%',
  left = '0',
  bottom = '-0.14em',
  swooshClassName = 'oa-swoosh-draw',
}: {
  children: ReactNode;
  width?: string;
  left?: string;
  bottom?: string;
  swooshClassName?: string;
}) {
  return (
    <span className="relative inline-block">
      {children}
      <Swoosh width={width} left={left} bottom={bottom} className={swooshClassName} />
    </span>
  );
}

interface PageHeadingProps {
  /** Text before the swoosh-underlined word. */
  before?: ReactNode;
  /** Single word accented with the signature jade swoosh. */
  accentWord: string;
  /** Text after the swoosh-underlined word. */
  after?: ReactNode;
  className?: string;
}

export function PageHeading({ before, accentWord, after, className = '' }: PageHeadingProps) {
  return (
    <h1
      className={`m-0 font-heading text-[clamp(34px,3.4vw,48px)] leading-[1.08] tracking-[-0.8px] text-[var(--text)] ${className}`.trim()}
    >
      {before}
      <SwooshWord>{accentWord}</SwooshWord>
      {after}
    </h1>
  );
}
