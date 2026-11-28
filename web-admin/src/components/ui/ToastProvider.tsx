import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { ToastCard } from './Toast';
import type { NoticeTone } from './StateNotice';

export interface ToastApi {
  notify: (message: string, tone?: NoticeTone) => void;
  success: (message: string) => void;
  error: (message: string) => void;
}

interface ToastEntry {
  id: number;
  message: string;
  tone: NoticeTone;
}

// Components rendered without the provider (unit tests mount views directly)
// fall back to a no-op instead of throwing.
const NOOP: ToastApi = {
  notify: () => {},
  success: () => {},
  error: () => {},
};

const ToastContext = createContext<ToastApi>(NOOP);

export function useToast(): ToastApi {
  return useContext(ToastContext);
}

const MAX_VISIBLE = 3;
let nextToastId = 0;

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [entries, setEntries] = useState<ToastEntry[]>([]);

  const dismiss = useCallback((id: number) => {
    setEntries((prev) => prev.filter((entry) => entry.id !== id));
  }, []);

  const notify = useCallback((message: string, tone: NoticeTone = 'info') => {
    nextToastId += 1;
    const id = nextToastId;
    setEntries((prev) => [...prev, { id, message, tone }].slice(-MAX_VISIBLE));
  }, []);

  const api = useMemo<ToastApi>(
    () => ({
      notify,
      success: (message: string) => notify(message, 'success'),
      error: (message: string) => notify(message, 'error'),
    }),
    [notify],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      {entries.length > 0 && (
        <div className="pointer-events-none fixed inset-x-0 top-4 z-50 flex flex-col items-center gap-2 px-4">
          {entries.map((entry) => (
            <div key={entry.id} className="pointer-events-auto w-full max-w-md">
              <ToastCard
                message={entry.message}
                tone={entry.tone}
                onClose={() => dismiss(entry.id)}
              />
            </div>
          ))}
        </div>
      )}
    </ToastContext.Provider>
  );
};
