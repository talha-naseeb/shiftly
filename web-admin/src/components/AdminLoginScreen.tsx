import React, { useId, useState } from 'react';
import { Eye, EyeOff, Languages, Moon, Sun } from 'lucide-react';
import {
  ApiError,
  loginAdmin,
  SERVICE_UNAVAILABLE_MESSAGE,
  UserSession,
} from '../api/client';
import {
  AuthDiscoveryResult,
  discoverAdminAuth,
  registerAdminWorkspace,
} from '../api/workspacesApi';
import { ShiftlyLogo } from './ShiftlyLogo';
import { Button } from './ui/Button';
import { StateNotice } from './ui/StateNotice';
import { Toast } from './ui/Toast';
import { inputClassName, labelClassName } from './ui/FormControls';

interface AdminLoginScreenProps {
  onAuthenticated: (session: UserSession) => void;
  isDark?: boolean;
  onToggleTheme?: () => void;
  isArabic?: boolean;
  onToggleLanguage?: () => void;
  sessionExpiredNotice?: string | null;
}

export const AdminLoginScreen: React.FC<AdminLoginScreenProps> = ({
  onAuthenticated,
  isDark = false,
  onToggleTheme,
  isArabic = false,
  onToggleLanguage,
  sessionExpiredNotice,
}) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [workspaceName, setWorkspaceName] = useState('');
  const [discovery, setDiscovery] = useState<AuthDiscoveryResult | null>(null);
  const passwordId = useId();

  const handleEmailBlur = async () => {
    if (mode !== 'login') return;
    const trimmed = email.trim().toLowerCase();
    if (!trimmed.includes('@') || !trimmed.includes('.')) {
      setDiscovery(null);
      return;
    }
    try {
      setDiscovery(await discoverAdminAuth(trimmed));
    } catch {
      // Discovery is advisory; keep login available.
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    setToast(null);
    try {
      if (mode === 'register') {
        onAuthenticated(
          await registerAdminWorkspace({
            email: email.trim(),
            password,
            firstName: firstName.trim(),
            lastName: lastName.trim(),
            workspaceName: workspaceName.trim(),
          }),
        );
      } else {
        onAuthenticated(await loginAdmin(email.trim(), password));
      }
    } catch (requestError) {
      // Availability/server problems go in a floating toast, never as a raw
      // inline dump. Credential errors (e.g. invalid email or password) stay
      // inline next to the form, where they belong.
      const isUnavailable =
        requestError instanceof ApiError &&
        requestError.message === SERVICE_UNAVAILABLE_MESSAGE;
      if (isUnavailable) {
        setToast(
          isArabic
            ? 'الخدمة غير متاحة مؤقتًا. حاول مرة أخرى بعد قليل.'
            : SERVICE_UNAVAILABLE_MESSAGE,
        );
      } else if (requestError instanceof ApiError) {
        setError(requestError.message);
      } else {
        setToast(
          isArabic
            ? 'تعذر تسجيل الدخول إلى بوابة الإدارة.'
            : 'Unable to sign in to the administration console.',
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const ssoWorkspaces = discovery?.workspaces.map((w) => w.name).filter(Boolean).join(', ');
  const ssoProvider = discovery?.workspaces[0]?.provider ?? 'SSO';

  return (
    <main className="min-h-screen bg-surface-canvas flex flex-col justify-between px-4 py-6 sm:px-6 transition-colors duration-200">
      {toast && <Toast message={toast} onClose={() => setToast(null)} />}
      {/* Quiet Top-End Controls */}
      <header className="w-full max-w-5xl mx-auto flex items-center justify-end gap-1">
        {onToggleLanguage && (
          <button
            type="button"
            onClick={onToggleLanguage}
            aria-label={isArabic ? 'Switch to English' : 'التبديل إلى العربية'}
            className="inline-flex items-center gap-1.5 min-h-[34px] px-2.5 py-1.5 rounded-lg text-xs font-medium text-ink-secondary hover:text-ink-primary hover:bg-surface-subtle transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 dark:focus-visible:ring-brand-400"
          >
            <Languages size={14} aria-hidden="true" />
            <span>{isArabic ? 'EN' : 'عربي'}</span>
          </button>
        )}
        {onToggleTheme && (
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg text-ink-secondary hover:text-ink-primary hover:bg-surface-subtle transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 dark:focus-visible:ring-brand-400"
          >
            {isDark ? (
              <Sun size={15} aria-hidden="true" />
            ) : (
              <Moon size={15} aria-hidden="true" />
            )}
          </button>
        )}
      </header>

      {/* Centered Minimalist Auth Card */}
      <div className="my-auto py-8 w-full max-w-[400px] mx-auto">
        <div className="flex flex-col items-center text-center mb-7">
          <ShiftlyLogo size="lg" surface="auto" showWordmark={false} />
          <h1 className="mt-4 text-xl font-semibold tracking-tight text-ink-primary">
            {mode === 'register'
              ? isArabic
                ? 'إنشاء مساحة عمل Shiftly'
                : 'Create your Shiftly workspace'
              : isArabic
                ? 'تسجيل الدخول إلى Shiftly'
                : 'Sign in to Shiftly'}
          </h1>
          <p className="mt-1 text-xs text-ink-muted">
            {mode === 'register'
              ? isArabic
                ? 'ابدأ بإعداد حساب المالك ومساحة عمل شركتك.'
                : 'Set up an owner account for your HR & attendance team.'
              : isArabic
                ? 'أدخل بريد العمل للمتابعة إلى لوحة التحكم.'
                : 'Enter your work credentials to access the admin console.'}
          </p>
        </div>

        <section className="rounded-2xl bg-surface-card border border-line shadow-card p-6 sm:p-7">
          <form className="space-y-4" onSubmit={handleSubmit} autoComplete="off">
            {sessionExpiredNotice && (
              <StateNotice
                tone="warning"
                role="alert"
                title={isArabic ? 'انتهت صلاحية الجلسة' : 'Session Expired'}
              >
                {sessionExpiredNotice}
              </StateNotice>
            )}

            {error && <StateNotice tone="error">{error}</StateNotice>}

            {mode === 'register' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block">
                  <span className={labelClassName}>
                    {isArabic ? 'الاسم الأول' : 'First name'}
                  </span>
                  <input
                    required
                    type="text"
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    className={inputClassName}
                  />
                </label>
                <label className="block">
                  <span className={labelClassName}>
                    {isArabic ? 'اسم العائلة' : 'Last name'}
                  </span>
                  <input
                    required
                    type="text"
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    className={inputClassName}
                  />
                </label>
                <label className="block sm:col-span-2">
                  <span className={labelClassName}>
                    {isArabic ? 'اسم الشركة / مساحة العمل' : 'Company / Workspace'}
                  </span>
                  <input
                    required
                    minLength={2}
                    type="text"
                    value={workspaceName}
                    onChange={(e) => setWorkspaceName(e.target.value)}
                    placeholder="Acme Operations"
                    className={inputClassName}
                  />
                </label>
              </div>
            )}

            <label className="block">
              <span className={labelClassName}>
                {isArabic ? 'البريد الإلكتروني' : 'Work email'}
              </span>
              <input
                required
                type="email"
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value);
                  if (discovery) setDiscovery(null);
                }}
                onBlur={() => void handleEmailBlur()}
                placeholder="name@company.com"
                className={inputClassName}
                autoComplete="off"
              />
            </label>

            {discovery && !discovery.passwordAllowed && mode === 'login' && (
              <StateNotice
                tone="warning"
                title={isArabic ? 'تسجيل الدخول الموحد (SSO) إلزامي' : 'Enterprise SSO Enforced'}
              >
                {isArabic
                  ? `تم تفعيل الدخول الموحد الإلزامي (${ssoProvider})${ssoWorkspaces ? ` لمساحة العمل (${ssoWorkspaces})` : ''}. يرجى المتابعة عبر مزود الهوية المؤسسي.`
                  : `${ssoProvider} SSO is enforced${ssoWorkspaces ? ` for ${ssoWorkspaces}` : ''}; password sign-in is disabled by workspace policy.`}
              </StateNotice>
            )}

            <div className="block">
              <label htmlFor={passwordId} className={labelClassName}>
                {isArabic ? 'كلمة المرور' : 'Password'}
              </label>
              <div className="relative">
                <input
                  id={passwordId}
                  required
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="••••••••••••"
                  className={`${inputClassName} pe-10`}
                  autoComplete={mode === 'register' ? 'new-password' : 'off'}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={
                    showPassword
                      ? isArabic
                        ? 'إخفاء كلمة المرور'
                        : 'Hide password'
                      : isArabic
                        ? 'إظهار كلمة المرور'
                        : 'Show password'
                  }
                  className="absolute inset-y-0 end-0 px-3 inline-flex items-center text-ink-muted hover:text-ink-primary transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 dark:focus-visible:ring-brand-400 rounded-e-lg"
                >
                  {showPassword ? (
                    <EyeOff size={15} aria-hidden="true" />
                  ) : (
                    <Eye size={15} aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <Button
              type="submit"
              variant="primary"
              size="lg"
              loading={submitting}
              className="w-full mt-1"
            >
              {submitting
                ? isArabic
                  ? mode === 'register'
                    ? 'جاري الإنشاء…'
                    : 'جاري الدخول…'
                  : mode === 'register'
                    ? 'Creating workspace…'
                    : 'Signing in…'
                : isArabic
                  ? mode === 'register'
                    ? 'إنشاء مساحة العمل'
                    : 'تسجيل الدخول'
                  : mode === 'register'
                    ? 'Create workspace'
                    : 'Sign in'}
            </Button>
          </form>
        </section>

        <p className="mt-5 text-center text-xs text-ink-muted">
          {mode === 'login'
            ? isArabic
              ? 'تحتاج مساحة عمل جديدة؟ '
              : 'Need a new workspace? '
            : isArabic
              ? 'لديك حساب بالفعل؟ '
              : 'Already have an account? '}
          <button
            type="button"
            onClick={() => {
              setError(null);
              setDiscovery(null);
              setMode((m) => (m === 'login' ? 'register' : 'login'));
            }}
            className="font-medium text-brand-600 dark:text-brand-400 hover:underline cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 dark:focus-visible:ring-brand-400"
          >
            {mode === 'login'
              ? isArabic
                ? 'إنشاء مساحة عمل'
                : 'Create one'
              : isArabic
                ? 'تسجيل الدخول'
                : 'Sign in'}
          </button>
        </p>
      </div>

      {/* Quiet Footer */}
      <footer className="w-full max-w-5xl mx-auto text-center text-[11px] text-ink-muted">
        {isArabic
          ? 'Shiftly · جميع جلسات الإدارة محمية ومُسجلة'
          : 'Shiftly · Audited HR & Attendance Console'}
      </footer>
    </main>
  );
};
