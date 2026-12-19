export type LogoSize = 'topbar' | 'sidebar' | 'footer' | 'auth' | 'header' | 'sm' | 'md' | 'lg';

const LOGO_HEIGHT_CLASS: Record<LogoSize, string> = {
  topbar: 'h-[28px]',
  sidebar: 'h-[32px]',
  footer: 'h-[34px]',
  auth: 'h-[36px]',
  header: 'h-[44px]',
  sm: 'h-[28px]',
  md: 'h-[34px]',
  lg: 'h-[44px]',
};

export function Logo({ size = 'md', className = '' }: { size?: LogoSize; className?: string }) {
  const heightClass = LOGO_HEIGHT_CLASS[size];

  return (
    <img
      src="/assets/oya-apply-logo.png"
      alt="Oya Apply"
      referrerPolicy="no-referrer"
      className={`${heightClass} w-auto block shrink-0 object-contain select-none ${className}`.trim()}
    />
  );
}
