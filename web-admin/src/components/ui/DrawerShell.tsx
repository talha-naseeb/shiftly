import React, { useEffect, useId } from 'react';
import { X } from 'lucide-react';
import { cn } from './cn';

export interface DrawerShellProps {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  widthClass?: string;
  footer?: React.ReactNode;
  children: React.ReactNode;
  closeLabel?: string;
  zIndexClass?: string;
}

export const DrawerShell: React.FC<DrawerShellProps> = ({
  open,
  onClose,
  title,
  subtitle,
  widthClass = 'max-w-xl',
  footer,
  children,
  closeLabel = 'Close',
  zIndexClass = 'z-50',
}) => {
  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className={cn(
        'fixed inset-0 flex justify-end bg-slate-950/60 backdrop-blur-sm motion-safe:animate-fadeIn',
        zIndexClass,
      )}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
        className={cn(
          'relative w-full h-full flex flex-col bg-surface-card border-s border-line shadow-2xl',
          widthClass,
        )}
      >
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-line">
          <div className="min-w-0">
            <h3
              id={titleId}
              className="text-base font-bold text-ink-primary"
            >
              {title}
            </h3>
            {subtitle && (
              <p className="mt-0.5 text-xs text-ink-muted">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={closeLabel}
            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-xl text-ink-muted hover:text-ink-primary hover:bg-surface-subtle transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 dark:focus-visible:ring-brand-400"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-5">{children}</div>

        {footer && (
          <div className="px-5 py-4 border-t border-line bg-surface-subtle/70">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};
