import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider, useToast, type ToastApi } from '../components/ui/ToastProvider';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('ToastProvider', () => {
  let container: HTMLDivElement;
  let root: Root | null = null;
  let captured: ToastApi | null = null;

  const Probe: React.FC = () => {
    captured = useToast();
    return null;
  };

  const mount = async (withProvider: boolean) => {
    const tree = withProvider
      ? React.createElement(ToastProvider, null, React.createElement(Probe))
      : React.createElement(Probe);
    await act(async () => {
      root!.render(tree);
    });
  };

  beforeEach(() => {
    captured = null;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    vi.useRealTimers();
    act(() => root?.unmount());
    container.remove();
    root = null;
  });

  it('stacks toasts in push order and drops the oldest past the cap', async () => {
    await mount(true);

    await act(async () => {
      captured?.success('first');
      captured?.error('second');
      captured?.notify('third', 'warning');
      captured?.notify('fourth', 'info');
    });

    const floating = Array.from(
      container.querySelectorAll('[role="alert"], [role="status"]'),
    ).map((node) => node.textContent);
    expect(floating).toEqual(['second', 'third', 'fourth']);
  });

  it('auto-dismisses and can be dismissed manually', async () => {
    vi.useFakeTimers();
    await mount(true);

    await act(async () => {
      captured?.error('temporary failure');
    });
    expect(container.textContent).toContain('temporary failure');

    await act(async () => {
      vi.advanceTimersByTime(6000);
    });
    expect(container.textContent).not.toContain('temporary failure');

    await act(async () => {
      captured?.error('stays until closed');
    });
    const dismiss = Array.from(container.querySelectorAll('button')).find(
      (button) => button.getAttribute('aria-label') === 'Dismiss',
    );
    expect(dismiss).toBeTruthy();
    await act(async () => {
      dismiss?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(container.textContent).not.toContain('stays until closed');
  });

  it('does not restart an existing toast timer when a later push re-renders it', async () => {
    vi.useFakeTimers();
    await mount(true);

    await act(async () => {
      captured?.error('first message');
    });
    await act(async () => {
      vi.advanceTimersByTime(5500);
    });
    await act(async () => {
      captured?.error('second message');
    });
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });

    expect(container.textContent).not.toContain('first message');
    expect(container.textContent).toContain('second message');
  });

  it('is a no-op without the provider so views can be mounted standalone', async () => {
    await mount(false);
    expect(() => captured?.success('nowhere')).not.toThrow();
    expect(container.textContent).not.toContain('nowhere');
  });
});
