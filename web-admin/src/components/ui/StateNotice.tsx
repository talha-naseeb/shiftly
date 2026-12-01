import React from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, type LucideIcon } from 'lucide-react';
import { cn } from './cn';

export type NoticeTone = 'info' | 'success' | 'warning' | 'error';

export interface StateNoticeProps {
  tone?: NoticeTone;
  title?: React.ReactNode;
  children: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
  role?: 'alert' | 'status';
}

export interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}

const TONE_STYLES: Record<NoticeTone, string> = {
  info:
    'border-sky-500/20 bg-sky-500/5 text-sky-900 dark:bg-sky-500/10 dark:text-sky-200',
  success:
    'border-emerald-500/20 bg-emerald-500/5 text-emerald-900 dark:bg-emerald-500/10 dark:text-emerald-200',
  warning:
    'border-amber-500/20 bg-amber-500/5 text-amber-900 dark:bg-amber-500/10 dark:text-amber-200',
  error:
    'border-rose-500/20 bg-rose-500/5 text-rose-900 dark:bg-rose-500/10 dark:text-rose-200',
};

const TONE_ICONS: Record<NoticeTone, LucideIcon> = {
  info: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  error: AlertCircle,
};

export const StateNotice: React.FC<StateNoticeProps> = ({
  tone = 'info',
  title,
  children,
  action,
  className,
  role,
}) => {
  const Icon = TONE_ICONS[tone];
  const resolvedRole = role ?? (tone === 'error' ? 'alert' : 'status');

  return (
    <div
      role={resolvedRole}
      className={cn(
        'flex items-start justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-xs',
        TONE_STYLES[tone],
        className,
      )}
    >
      <div className="flex items-start gap-2.5 min-w-0">
        <Icon size={16} className="mt-0.5 flex-shrink-0" aria-hidden="true" />
        <div className="min-w-0 leading-relaxed">
          {title && <div className="font-bold">{title}</div>}
          <div className={cn(title ? 'mt-0.5' : 'font-semibold')}>{children}</div>
        </div>
      </div>
      {action && <div className="ms-2 flex-shrink-0 self-center">{action}</div>}
    </div>
  );
};

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  title,
  description,
  action,
  className,
}) => {
  return (
    <div
      className={cn(
        'rounded-xl border border-dashed border-line bg-surface-subtle/60 px-6 py-10 text-center',
        className,
      )}
    >
      {icon && (
        <div className="mx-auto mb-3 inline-flex h-11 w-11 items-center justify-center rounded-xl bg-surface-card border border-line text-ink-muted shadow-card">
          {icon}
        </div>
      )}
      <h3 className="text-sm font-semibold text-ink-primary">{title}</h3>
      {description && (
        <p className="mt-1 text-xs sm:text-sm text-ink-secondary max-w-md mx-auto">
          {description}
        </p>
      )}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
};
