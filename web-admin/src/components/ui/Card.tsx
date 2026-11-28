import React from 'react';
import { cn } from './cn';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  padding?: 'none' | 'sm' | 'md' | 'lg';
}

export interface CardHeaderProps {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}

export interface CardContentProps extends React.HTMLAttributes<HTMLDivElement> {}

const PADDING_MAP: Record<NonNullable<CardProps['padding']>, string> = {
  none: '',
  sm: 'p-4',
  md: 'p-5',
  lg: 'p-6',
};

export const Card: React.FC<CardProps> = ({
  padding = 'none',
  className,
  children,
  ...rest
}) => {
  return (
    <div
      className={cn(
        'rounded-xl border border-line bg-surface-card shadow-card',
        PADDING_MAP[padding],
        className,
      )}
      {...rest}
    >
      {children}
    </div>
  );
};

export const CardHeader: React.FC<CardHeaderProps> = ({
  title,
  subtitle,
  action,
  className,
}) => {
  return (
    <div
      className={cn(
        'flex flex-wrap items-start justify-between gap-3 px-5 py-4 border-b border-line',
        className,
      )}
    >
      <div className="min-w-0">
        <h2 className="text-sm sm:text-base font-semibold text-ink-primary">
          {title}
        </h2>
        {subtitle && (
          <p className="mt-0.5 text-xs text-ink-muted">{subtitle}</p>
        )}
      </div>
      {action && <div className="flex items-center gap-2 shrink-0">{action}</div>}
    </div>
  );
};

export const CardContent: React.FC<CardContentProps> = ({
  className,
  children,
  ...rest
}) => {
  return (
    <div className={cn('p-5', className)} {...rest}>
      {children}
    </div>
  );
};
