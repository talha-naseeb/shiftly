import React, { useEffect, useRef, useState } from 'react';
import { Sparkles, Send } from 'lucide-react';
import { askCopilot, CopilotResponse } from '../api/copilotApi';
import { AdminTab } from './Sidebar';
import { ModalShell } from './ui/ModalShell';
import { Button } from './ui/Button';
import { StateNotice } from './ui/StateNotice';
import { inputClassName } from './ui/FormControls';
import { cn } from './ui/cn';

interface CopilotModalProps {
  open: boolean;
  onClose: () => void;
  isArabic: boolean;
  workspaceId?: string | null;
  onNavigate?: (tab: AdminTab) => void;
}

const QUICK_PROMPTS = [
  { en: 'Who is off today?', ar: 'من في إجازة اليوم؟' },
  { en: 'Pending approvals', ar: 'الموافقات المعلقة' },
  { en: 'Expiring documents', ar: 'الوثائق قريبة الانتهاء' },
  { en: 'Latest payroll run', ar: 'آخر مسير رواتب' },
] as const;

function resolveActionTab(action: string): AdminTab | null {
  const normalized = action.toLowerCase();
  if (normalized.includes('payroll') || normalized.includes('anomaly')) {
    return 'payroll';
  }
  if (normalized.includes('attendance') || normalized.includes('radar')) {
    return 'attendance';
  }
  if (
    normalized.includes('document') ||
    normalized.includes('employee') ||
    normalized.includes('offboard')
  ) {
    return 'employees';
  }
  if (
    normalized.includes('approval') ||
    normalized.includes('leave') ||
    /\boff\b/.test(normalized)
  ) {
    return 'leaves';
  }
  return null;
}

export const CopilotModal: React.FC<CopilotModalProps> = ({
  open,
  onClose,
  isArabic,
  workspaceId = null,
  onNavigate,
}) => {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [response, setResponse] = useState<CopilotResponse | null>(null);
  const requestSeqRef = useRef(0);

  useEffect(() => {
    requestSeqRef.current += 1;
    setQuestion('');
    setLoading(false);
    setError(null);
    setResponse(null);
  }, [workspaceId]);

  useEffect(() => {
    if (!open) {
      requestSeqRef.current += 1;
      setLoading(false);
    }
  }, [open]);

  const submit = async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    const seq = ++requestSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await askCopilot(trimmed);
      if (requestSeqRef.current !== seq) return;
      setResponse(res);
    } catch (err: unknown) {
      if (requestSeqRef.current !== seq) return;
      const message =
        err instanceof Error && err.message ? err.message : 'Copilot request failed.';
      setError(message);
    } finally {
      if (requestSeqRef.current === seq) {
        setLoading(false);
      }
    }
  };

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      usePortal={true}
      zIndexClass="z-[100]"
      maxWidthClass="max-w-lg"
      closeLabel={isArabic ? 'إغلاق' : 'Close'}
      title={
        <span className="flex items-center gap-2">
          <Sparkles
            size={18}
            aria-hidden="true"
            className="text-brand-600 dark:text-brand-400"
          />
          <span>
            {isArabic ? 'مساعد الموارد البشرية الذكي (Shiftly)' : 'Shiftly AI Copilot'}
          </span>
        </span>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap gap-1.5">
          {QUICK_PROMPTS.map((p) => {
            const label = isArabic ? p.ar : p.en;
            return (
              <button
                key={p.en}
                type="button"
                disabled={loading}
                onClick={() => {
                  setQuestion(label);
                  void submit(p.en);
                }}
                className="px-3 py-1.5 rounded-full text-xs font-semibold bg-surface-subtle text-ink-secondary hover:bg-brand-50 hover:text-brand-700 dark:hover:bg-brand-500/15 dark:hover:text-brand-400 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 dark:focus-visible:ring-brand-400"
              >
                {label}
              </button>
            );
          })}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit(question);
          }}
          className="flex gap-2"
        >
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder={
              isArabic
                ? 'اسأل عن الإجازات، الموافقات، الوثائق أو الرواتب...'
                : 'Ask about leaves, approvals, expiring docs, or payroll...'
            }
            className={cn(inputClassName, 'flex-1')}
          />
          <Button type="submit" variant="primary" size="md" loading={loading}>
            {!loading && <Send size={14} className="rtl:rotate-180" aria-hidden="true" />}
            <span>{loading ? '...' : isArabic ? 'إرسال' : 'Ask'}</span>
          </Button>
        </form>

        {error && <StateNotice tone="error">{error}</StateNotice>}

        {response && (
          <div className="rounded-xl bg-surface-subtle p-4 space-y-3 border border-line">
            <p className="text-sm font-semibold text-ink-primary">{response.answer}</p>

            {response.cards.length > 0 && (
              <div className="grid grid-cols-2 gap-2">
                {response.cards.map((c, idx) => (
                  <div
                    key={idx}
                    className="rounded-lg bg-surface-card p-2.5 border border-line"
                  >
                    <div className="text-[11px] text-ink-muted truncate">{c.title}</div>
                    <div className="text-sm font-bold text-ink-primary tabular-nums">
                      {c.value}
                    </div>
                    {c.detail && (
                      <div className="text-[11px] text-ink-secondary truncate">
                        {c.detail}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {response.suggestedActions.length > 0 && (
              <div className="pt-2 border-t border-line space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                  {isArabic ? 'إجراءات مقترحة' : 'Suggested actions'}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {response.suggestedActions.map((action) => (
                    <button
                      key={action}
                      type="button"
                      disabled={loading}
                      onClick={() => {
                        const targetTab = onNavigate ? resolveActionTab(action) : null;
                        if (targetTab && onNavigate) {
                          onNavigate(targetTab);
                          onClose();
                          return;
                        }
                        setQuestion(action);
                        void submit(action);
                      }}
                      className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-surface-card border border-line text-ink-primary hover:border-brand-600/40 hover:text-brand-700 dark:hover:text-brand-400 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 dark:focus-visible:ring-brand-400"
                    >
                      {action}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </ModalShell>
  );
};
