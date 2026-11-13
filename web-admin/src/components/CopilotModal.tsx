import React, { useState } from 'react';
import { Sparkles, X, Send } from 'lucide-react';
import { askCopilot, CopilotResponse } from '../api/copilotApi';

interface CopilotModalProps {
  open: boolean;
  onClose: () => void;
  isArabic: boolean;
}

const QUICK_PROMPTS = [
  'Who is off today?',
  'Pending approvals',
  'Expiring documents',
  'Latest payroll run',
];

export const CopilotModal: React.FC<CopilotModalProps> = ({ open, onClose, isArabic }) => {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [response, setResponse] = useState<CopilotResponse | null>(null);

  if (!open) return null;

  const submit = async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    setLoading(true);
    setError(null);
    try {
      const res = await askCopilot(trimmed);
      setResponse(res);
    } catch (err: any) {
      setError(err?.message || 'Copilot request failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-white">
            <Sparkles size={18} className="text-macq-orange" />
            <span>{isArabic ? 'مساعد الموارد البشرية الذكي' : 'MacqHR AI Copilot'}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="flex flex-wrap gap-1.5">
            {QUICK_PROMPTS.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => {
                  setQuestion(p);
                  void submit(p);
                }}
                className="px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-macq-orange/10 hover:text-macq-orange transition-colors"
              >
                {p}
              </button>
            ))}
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
              placeholder={isArabic ? 'اسأل عن الإجازات، الموافقات، الوثائق أو الرواتب...' : 'Ask about leaves, approvals, expiring docs, or payroll...'}
              className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-macq-orange"
            />
            <button
              type="submit"
              disabled={loading}
              className="px-4 py-2 rounded-xl bg-macq-orange text-white text-sm font-bold flex items-center gap-1.5 disabled:opacity-50"
            >
              <Send size={14} />
              <span>{loading ? '...' : isArabic ? 'إرسال' : 'Ask'}</span>
            </button>
          </form>

          {error && <p className="text-xs text-red-500 font-medium">{error}</p>}

          {response && (
            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 p-4 space-y-3 border border-slate-200 dark:border-slate-700">
              <p className="text-sm font-semibold text-slate-900 dark:text-white">{response.answer}</p>
              {response.cards.length > 0 && (
                <div className="grid grid-cols-2 gap-2">
                  {response.cards.map((c, idx) => (
                    <div
                      key={idx}
                      className="rounded-lg bg-white dark:bg-slate-900 p-2.5 border border-slate-200 dark:border-slate-700"
                    >
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{c.title}</div>
                      <div className="text-sm font-bold text-slate-900 dark:text-white">{c.value}</div>
                      {c.detail && <div className="text-[11px] text-slate-400 truncate">{c.detail}</div>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
