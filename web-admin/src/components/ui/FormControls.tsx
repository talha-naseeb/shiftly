import React from 'react';
import { cn } from './cn';

export const labelClassName =
  'block text-xs font-medium text-ink-secondary mb-1.5';

export const inputClassName =
  'w-full min-h-[38px] rounded-lg border border-line bg-surface-card px-3 py-2 text-xs sm:text-[13px] text-ink-primary placeholder:text-ink-muted transition-colors focus-visible:outline-none focus-visible:border-brand-600 focus-visible:ring-2 focus-visible:ring-brand-600/20 dark:focus-visible:border-brand-400 dark:focus-visible:ring-brand-400/25 disabled:opacity-60 disabled:cursor-not-allowed';

export const selectClassName =
  'min-h-[38px] rounded-lg border border-line bg-surface-card ps-3 py-2 text-xs sm:text-[13px] font-medium text-ink-primary transition-colors focus-visible:outline-none focus-visible:border-brand-600 focus-visible:ring-2 focus-visible:ring-brand-600/20 dark:focus-visible:border-brand-400 dark:focus-visible:ring-brand-400/25 disabled:opacity-60 disabled:cursor-not-allowed';

export const textareaClassName =
  'w-full rounded-lg border border-line bg-surface-card px-3 py-2 text-xs sm:text-[13px] text-ink-primary placeholder:text-ink-muted transition-colors focus-visible:outline-none focus-visible:border-brand-600 focus-visible:ring-2 focus-visible:ring-brand-600/20 dark:focus-visible:border-brand-400 dark:focus-visible:ring-brand-400/25 disabled:opacity-60 disabled:cursor-not-allowed';

export interface FormFieldProps {
  label: string;
  htmlFor?: string;
  error?: string | null;
  hint?: string;
  required?: boolean;
  className?: string;
  children: React.ReactNode;
}

export const FormField: React.FC<FormFieldProps> = ({
  label,
  htmlFor,
  error,
  hint,
  required,
  className,
  children,
}) => {
  return (
    <div className={cn('block', className)}>
      <label htmlFor={htmlFor} className={labelClassName}>
        {label}
        {required && (
          <span className="text-rose-600 dark:text-rose-400 ms-0.5" aria-hidden="true">
            *
          </span>
        )}
      </label>
      {children}
      {hint && !error && (
        <p className="mt-1 text-[11px] text-ink-muted">{hint}</p>
      )}
      {error && (
        <p role="alert" className="mt-1 text-[11px] font-medium text-rose-600 dark:text-rose-400">
          {error}
        </p>
      )}
    </div>
  );
};
