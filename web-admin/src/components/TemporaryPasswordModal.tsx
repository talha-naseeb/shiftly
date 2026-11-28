import React, { useState } from 'react';
import { Check, Copy, KeyRound } from 'lucide-react';
import { ModalShell } from './ui/ModalShell';
import { Button } from './ui/Button';
import { StateNotice } from './ui/StateNotice';

interface TemporaryPasswordModalProps {
  password: string;
  employeeName: string;
  isArabic: boolean;
  onClose: () => void;
}

export const TemporaryPasswordModal: React.FC<TemporaryPasswordModalProps> = ({
  password,
  employeeName,
  isArabic,
  onClose,
}) => {
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(password);
      setCopied(true);
      setCopyError(false);
    } catch {
      setCopied(false);
      setCopyError(true);
    }
  };

  const title = isArabic ? 'كلمة المرور المؤقتة' : 'Temporary password';

  return (
    <ModalShell
      open={true}
      onClose={onClose}
      zIndexClass="z-[60]"
      maxWidthClass="max-w-md"
      closeLabel={isArabic ? 'إغلاق كلمة المرور المؤقتة' : 'Close temporary password'}
      title={
        <span className="flex items-center gap-2">
          <KeyRound size={18} aria-hidden="true" className="text-brand-600 dark:text-brand-400" />
          <span>{title}</span>
        </span>
      }
      subtitle={employeeName}
      footer={
        <div className="flex justify-end">
          <Button variant="navy" size="md" onClick={onClose}>
            {isArabic ? 'تم' : 'Done'}
          </Button>
        </div>
      }
    >
      <div className="flex items-center gap-2 rounded-xl border border-line bg-surface-subtle px-3.5 py-3">
        <code className="flex-1 select-all break-all font-mono text-sm font-bold tracking-wide text-ink-primary tabular-nums">
          {password}
        </code>
        <Button
          type="button"
          variant="primary"
          size="sm"
          onClick={() => void handleCopy()}
          aria-label={isArabic ? 'نسخ كلمة المرور' : 'Copy password'}
        >
          {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
          <span>
            {copied
              ? isArabic
                ? 'تم النسخ'
                : 'Copied'
              : isArabic
                ? 'نسخ'
                : 'Copy'}
          </span>
        </Button>
      </div>

      {copyError && (
        <StateNotice tone="error" className="mt-3">
          {isArabic
            ? 'تعذر النسخ التلقائي — انسخ كلمة المرور يدوياً.'
            : 'Automatic copy failed — copy the password manually.'}
        </StateNotice>
      )}

      <StateNotice tone="warning" className="mt-4">
        {isArabic
          ? 'تظهر كلمة المرور مرة واحدة فقط. اطلب من الموظف تغييرها بعد تسجيل الدخول.'
          : 'This is shown once. Ask the employee to change it after signing in.'}
      </StateNotice>
    </ModalShell>
  );
};
