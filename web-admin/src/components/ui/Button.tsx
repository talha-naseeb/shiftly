import React from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from './cn';

export type ButtonVariant = 'primary' | 'navy' | 'secondary' | 'outline' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-brand-600 text-white hover:bg-brand-700 active:bg-brand-800 dark:bg-brand-500 dark:hover:bg-brand-600',
  navy:
    'bg-brand-navy text-white hover:bg-brand-navyDark dark:bg-white/10 dark:hover:bg-white/15',
  secondary:
    'bg-surface-subtle text-ink-primary hover:bg-line/70',
  outline:
    'border border-line bg-surface-card text-ink-secondary hover:bg-surface-subtle hover:text-ink-primary',
  ghost:
    'text-ink-secondary hover:bg-surface-subtle hover:text-ink-primary',
  danger:
    'bg-rose-600 text-white hover:bg-rose-700 focus-visible:ring-rose-600',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'min-h-[34px] px-3 py-1.5 text-xs',
  md: 'min-h-[38px] px-3.5 py-2 text-xs sm:text-[13px]',
  lg: 'min-h-[42px] px-4 py-2.5 text-sm',
};

export const Button: React.FC<ButtonProps> = ({
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled,
  type = 'button',
  className,
  children,
  ...rest
}) => {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2 focus-visible:ring-offset-surface-card dark:focus-visible:ring-brand-400',
        VARIANT_CLASSES[variant],
        SIZE_CLASSES[size],
        className,
      )}
      {...rest}
    >
      {loading && (
        <Loader2
          size={14}
          className="motion-safe:animate-spin flex-shrink-0"
          aria-hidden="true"
        />
      )}
      {children}
    </button>
  );
};
