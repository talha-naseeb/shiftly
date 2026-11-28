export type ToastTone = 'info' | 'success' | 'warning' | 'error';

export interface ToastMessage {
  id: number;
  message: string;
  tone: ToastTone;
}

type Listener = (toasts: ToastMessage[]) => void;

const MAX_VISIBLE = 3;
const DEFAULT_DURATION_MS = 4000;

let nextId = 0;
let queue: ToastMessage[] = [];
const listeners = new Set<Listener>();
const timers = new Map<number, ReturnType<typeof setTimeout>>();

function emit() {
  listeners.forEach((listener) => listener(queue));
}

function clearTimer(id: number) {
  const timer = timers.get(id);
  if (timer) {
    clearTimeout(timer);
    timers.delete(id);
  }
}

export function dismissToast(id: number): void {
  clearTimer(id);
  queue = queue.filter((toast) => toast.id !== id);
  emit();
}

export function showToast(
  message: string,
  tone: ToastTone = 'info',
  durationMs: number = DEFAULT_DURATION_MS
): number {
  nextId += 1;
  const id = nextId;
  const overflowed = [...queue, { id, message, tone }];
  queue = overflowed.slice(-MAX_VISIBLE);
  overflowed
    .slice(0, overflowed.length - queue.length)
    .forEach((dropped) => clearTimer(dropped.id));
  if (durationMs > 0) {
    timers.set(
      id,
      setTimeout(() => dismissToast(id), durationMs)
    );
  }
  emit();
  return id;
}

export const showSuccess = (message: string) => showToast(message, 'success');
export const showError = (message: string) => showToast(message, 'error');
export const showWarning = (message: string) => showToast(message, 'warning');

export function subscribeToToasts(listener: Listener): () => void {
  listeners.add(listener);
  listener(queue);
  return () => {
    listeners.delete(listener);
  };
}

/** Test/navigation-reset helper: drops pending toasts and their timers. */
export function clearToasts(): void {
  timers.forEach((timer) => clearTimeout(timer));
  timers.clear();
  queue = [];
  emit();
}
