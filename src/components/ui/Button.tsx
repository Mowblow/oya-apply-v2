import type { ButtonHTMLAttributes, ReactNode } from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'text';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  fullWidth?: boolean;
  children: ReactNode;
}

export function getButtonClasses(variant: ButtonVariant = 'primary', fullWidth = false): string {
  const width = fullWidth ? 'w-full' : '';
  if (variant === 'primary') {
    return `oa-btn-primary inline-flex min-h-[56px] items-center justify-center gap-2.5 rounded-[14px] px-6 text-[18px] font-bold leading-none disabled:opacity-60 ${width}`.trim();
  }
  if (variant === 'secondary') {
    return `oa-btn-outline inline-flex min-h-[52px] items-center justify-center gap-2 rounded-[14px] px-5 text-[17px] font-bold leading-none disabled:opacity-60 ${width}`.trim();
  }
  return `oa-btn-text inline-flex min-h-[44px] items-center justify-center gap-1.5 text-[16px] font-bold underline underline-offset-4 disabled:opacity-60 ${width}`.trim();
}

export function Button({
  variant = 'primary',
  fullWidth = false,
  className = '',
  type = 'button',
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`${getButtonClasses(variant, fullWidth)} ${className}`.trim()}
      {...props}
    />
  );
}
