import { useState } from 'react';

export function Logo({ size = 'md' }: { size?: 'sm' | 'md' | 'lg' }) {
  const [imgFailed, setImgFailed] = useState(false);

  const heightClass =
    size === 'sm' ? 'h-8' : size === 'lg' ? 'h-12' : 'h-9';

  const wordmarkTextClass =
    size === 'sm' ? 'text-[22px]' : size === 'lg' ? 'text-[34px]' : 'text-[25px]';

  const swooshClass =
    size === 'sm' ? 'w-24 h-2' : size === 'lg' ? 'w-36 h-3' : 'w-28 h-2.5';

  const wordmark = (
    <span className="inline-flex flex-col items-start select-none shrink-0" role="img" aria-label="Oya Apply">
      <span className={`font-heading italic ${wordmarkTextClass} leading-none tracking-tight`}>
        <span className="text-[#f06543]">oya </span>
        <span className="text-[#246eb9] dark:text-[#5a9ef0]">apply</span>
      </span>
      <svg
        aria-hidden="true"
        viewBox="0 0 150 14"
        className={`${swooshClass} mt-0.5 block`}
        fill="none"
      >
        <path
          d="M4 5.5C40 12.5 98 12 145 3"
          stroke="#38b038"
          strokeWidth="4.5"
          strokeLinecap="round"
        />
      </svg>
    </span>
  );

  if (imgFailed) {
    return wordmark;
  }

  return (
    <span className="inline-flex items-center shrink-0">
      <img
        src="/assets/aistudio/1797238060213_3db93dbd.jpg"
        alt="Oya Apply"
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={`${heightClass} w-auto object-contain brightness-[1.04] contrast-[1.06] mix-blend-multiply select-none dark:hidden`}
      />
      <span className="hidden dark:inline-flex">{wordmark}</span>
    </span>
  );
}
