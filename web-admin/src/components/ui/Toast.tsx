import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { StateNotice, type NoticeTone } from './StateNotice';

export interface ToastProps {
  message: string;
  tone?: NoticeTone;
  durationMs?: number;
  onClose: () => void;
}

// Shared floating toast: a non-blocking notification card that appears at
// the top of the screen and auto-dismisses. Use this for transient
// server/availability problems instead of dumping raw error text inline.
// Prefer `useToast()` from ToastProvider so several messages stack.
export const ToastCard: React.FC<ToastProps> = ({
  message,
  tone = 'error',
  durationMs = 6000,
  onClose,
}) => {
  // onClose is normally an inline arrow, so its identity changes every render;
  // depending on it would restart the timer on each keystroke and the toast
  // would never auto-dismiss.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (durationMs <= 0) return;
    const timer = setTimeout(() => closeRef.current(), durationMs);
    return () => clearTimeout(timer);
  }, [durationMs]);

  return (
    <div className="w-full rounded-xl bg-surface-card shadow-card">
      <StateNotice
        tone={tone}
        action={
          <button
            type="button"
            onClick={onClose}
            aria-label="Dismiss"
            className="inline-flex items-center justify-center rounded-md p-1 opacity-70 transition-opacity hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 dark:focus-visible:ring-brand-400 cursor-pointer"
          >
            <X size={14} aria-hidden="true" />
          </button>
        }
      >
        {message}
      </StateNotice>
    </div>
  );
};

export const Toast: React.FC<ToastProps> = (props) => (
  <div className="pointer-events-none fixed inset-x-0 top-4 z-50 flex justify-center px-4">
    <div className="pointer-events-auto w-full max-w-md">
      <ToastCard {...props} />
    </div>
  </div>
);
