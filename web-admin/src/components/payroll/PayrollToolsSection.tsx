import React, { useId } from 'react';
import { Calculator, PlugZap, RefreshCw, ShieldAlert } from 'lucide-react';
import { IntegrationConfigItem } from '../../api/client';
import { EosbResult, PayrollAnomalyReport } from '../../api/copilotApi';
import { PayrollRunRecord } from '../../api/client';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card, CardContent, CardHeader } from '../ui/Card';
import { FormField, inputClassName, selectClassName } from '../ui/FormControls';
import { cn } from '../ui/cn';

interface PayrollToolsSectionProps {
  isArabic: boolean;
  integrations: IntegrationConfigItem[];
  onRetryOutbox: () => Promise<void>;
  onToggleProvider: (provider: 'TEAMS' | 'OUTLOOK' | 'ENTRA_SSO', enabled: boolean) => Promise<void>;
  onTestProvider: (provider: 'TEAMS' | 'OUTLOOK' | 'ENTRA_SSO') => Promise<void>;
  activeRun: PayrollRunRecord | null;
  busyAction: boolean;
  auditingAnomaly: boolean;
  anomalyReport: PayrollAnomalyReport | null;
  onRunAnomalyAudit: () => Promise<void>;
  eosbCountry: 'SA' | 'AE';
  setEosbCountry: (v: 'SA' | 'AE') => void;
  eosbTermType: 'TERMINATION' | 'RESIGNATION';
  setEosbTermType: (v: 'TERMINATION' | 'RESIGNATION') => void;
  eosbBasic: string;
  setEosbBasic: (v: string) => void;
  eosbTotal: string;
  setEosbTotal: (v: string) => void;
  eosbYears: string;
  setEosbYears: (v: string) => void;
  eosbResult: EosbResult | null;
  onCalculateEosb: () => Promise<void>;
}

export const PayrollToolsSection: React.FC<PayrollToolsSectionProps> = ({
  isArabic,
  integrations,
  onRetryOutbox,
  onToggleProvider,
  onTestProvider,
  activeRun,
  busyAction,
  auditingAnomaly,
  anomalyReport,
  onRunAnomalyAudit,
  eosbCountry,
  setEosbCountry,
  eosbTermType,
  setEosbTermType,
  eosbBasic,
  setEosbBasic,
  eosbTotal,
  setEosbTotal,
  eosbYears,
  setEosbYears,
  eosbResult,
  onCalculateEosb,
}) => {
  const countryId = useId();
  const termTypeId = useId();
  const basicId = useId();
  const totalId = useId();
  const yearsId = useId();

  return (
    <div className="space-y-6">
      {/* Microsoft 365 & Enterprise Integrations Panel */}
      {integrations.length > 0 && (
        <Card>
          <CardHeader
            title={
              <span className="inline-flex items-center gap-2">
                <PlugZap size={18} className="text-brand-600 dark:text-brand-400" aria-hidden="true" />
                <span>
                  {isArabic
                    ? 'تكاملات مايكروسوفت 365 والمؤسسة (M7.3–M7.7)'
                    : 'Microsoft 365 & Enterprise Integrations (Teams, Outlook, Entra ID)'}
                </span>
              </span>
            }
            action={
              <Button variant="secondary" size="sm" onClick={() => void onRetryOutbox()}>
                <RefreshCw size={13} aria-hidden="true" />
                <span>
                  {isArabic ? 'إعادة محاولة المهام الفاشلة' : 'Retry Queued Outbox'}
                </span>
              </Button>
            }
          />
          <CardContent>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {integrations.map((cfg) => (
                <div
                  key={cfg.provider}
                  className="p-4 rounded-xl bg-surface-subtle border border-line space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-xs text-ink-primary">{cfg.provider}</span>
                    <Badge tone={cfg.enabled ? 'success' : 'neutral'}>
                      {cfg.enabled
                        ? isArabic
                          ? 'مفعّل'
                          : 'ENABLED'
                        : isArabic
                          ? 'معطّل'
                          : 'DISABLED'}
                    </Badge>
                  </div>
                  <p className="text-xs text-ink-secondary font-mono tabular-nums">
                    {cfg.lastErrorMessage
                      ? `${isArabic ? 'آخر خطأ:' : 'Last error:'} ${cfg.lastErrorMessage}`
                      : cfg.lastSuccessAt
                        ? `${isArabic ? 'آخر نجاح:' : 'Last OK:'} ${new Date(cfg.lastSuccessAt).toLocaleTimeString()}`
                        : isArabic
                          ? 'جاهز للإرسال'
                          : 'Ready for dispatch'}
                  </p>
                  <div className="flex items-center gap-2 pt-1">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => void onToggleProvider(cfg.provider, !cfg.enabled)}
                    >
                      {cfg.enabled
                        ? isArabic
                          ? 'تعطيل'
                          : 'Disable'
                        : isArabic
                          ? 'تفعيل'
                          : 'Enable'}
                    </Button>
                    <Button
                      variant="navy"
                      size="sm"
                      onClick={() => void onTestProvider(cfg.provider)}
                    >
                      {isArabic ? 'اختبار الاتصال' : 'Test Connection'}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Payroll Anomaly Guard & KSA/UAE EOSB Calculator */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader
            title={
              <span className="inline-flex items-center gap-2">
                <ShieldAlert size={17} className="text-brand-600 dark:text-brand-400" aria-hidden="true" />
                <span>{isArabic ? 'فحص شذوذ مسير الرواتب' : 'Payroll Anomaly Guard'}</span>
              </span>
            }
            action={
              <Button
                variant="primary"
                size="sm"
                loading={auditingAnomaly}
                disabled={!activeRun || busyAction || auditingAnomaly}
                onClick={() => void onRunAnomalyAudit()}
              >
                {isArabic ? 'تدقيق المسير' : 'Run Anomaly Audit'}
              </Button>
            }
          />
          <CardContent className="space-y-3">
            {!activeRun && (
              <p className="text-xs text-ink-secondary">
                {isArabic
                  ? 'قم بإعداد مسير رواتب أولاً لتشغيل التدقيق.'
                  : 'Prepare a payroll run for this period to audit anomalies.'}
              </p>
            )}
            {anomalyReport && (
              <div className="space-y-2 text-xs">
                <p className="font-semibold text-ink-primary">
                  {anomalyReport.anomalyCount === 0
                    ? isArabic
                      ? 'لا توجد مؤشرات شذوذ — آمن للقفل.'
                      : 'No anomalies detected — safe to lock.'
                    : isArabic
                      ? `تم العثور على ${anomalyReport.anomalyCount} تنبيهات للفترة ${anomalyReport.period}:`
                      : `${anomalyReport.anomalyCount} flag(s) found for ${anomalyReport.period}:`}
                </p>
                {anomalyReport.anomalies.map((a, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl p-3 bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 text-amber-900 dark:text-amber-200"
                  >
                    <span className="font-bold">
                      [{a.severity}] {a.employeeName || a.code}:{' '}
                    </span>
                    <span>{a.message}</span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader
            title={
              <span className="inline-flex items-center gap-2">
                <Calculator size={17} className="text-brand-600 dark:text-brand-400" aria-hidden="true" />
                <span>
                  {isArabic
                    ? 'حاسبة مكافأة نهاية الخدمة (السعودية / الإمارات)'
                    : 'KSA & UAE EOSB Calculator'}
                </span>
              </span>
            }
          />
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <FormField label={isArabic ? 'الدولة' : 'Country'} htmlFor={countryId}>
                <select
                  id={countryId}
                  value={eosbCountry}
                  onChange={(e) => setEosbCountry(e.target.value as 'SA' | 'AE')}
                  className={cn(selectClassName, 'w-full')}
                >
                  <option value="SA">{isArabic ? 'السعودية (SAR)' : 'KSA (SAR)'}</option>
                  <option value="AE">{isArabic ? 'الإمارات (AED)' : 'UAE (AED)'}</option>
                </select>
              </FormField>

              <FormField label={isArabic ? 'سبب الانتهاء' : 'Termination Type'} htmlFor={termTypeId}>
                <select
                  id={termTypeId}
                  value={eosbTermType}
                  onChange={(e) => setEosbTermType(e.target.value as 'TERMINATION' | 'RESIGNATION')}
                  className={cn(selectClassName, 'w-full')}
                >
                  <option value="TERMINATION">{isArabic ? 'إنهاء خدمات' : 'Termination'}</option>
                  <option value="RESIGNATION">{isArabic ? 'استقالة' : 'Resignation'}</option>
                </select>
              </FormField>

              <FormField label={isArabic ? 'الراتب الأساسي' : 'Basic Salary'} htmlFor={basicId}>
                <input
                  id={basicId}
                  type="number"
                  value={eosbBasic}
                  onChange={(e) => setEosbBasic(e.target.value)}
                  placeholder="8000"
                  className={cn(inputClassName, 'tabular-nums')}
                />
              </FormField>

              <FormField label={isArabic ? 'الأجر الإجمالي' : 'Total Wage'} htmlFor={totalId}>
                <input
                  id={totalId}
                  type="number"
                  value={eosbTotal}
                  onChange={(e) => setEosbTotal(e.target.value)}
                  placeholder="10000"
                  className={cn(inputClassName, 'tabular-nums')}
                />
              </FormField>

              <FormField label={isArabic ? 'سنوات الخدمة' : 'Years of Service'} htmlFor={yearsId}>
                <input
                  id={yearsId}
                  type="number"
                  value={eosbYears}
                  onChange={(e) => setEosbYears(e.target.value)}
                  placeholder="5"
                  className={cn(inputClassName, 'tabular-nums')}
                />
              </FormField>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <Button variant="navy" size="sm" onClick={() => void onCalculateEosb()}>
                {isArabic ? 'احسب المكافأة' : 'Calculate EOSB'}
              </Button>
              {eosbResult && (
                <div className="text-end tabular-nums">
                  <span className="text-xs text-ink-secondary me-2">
                    {isArabic ? 'المستحق:' : 'Payable:'}
                  </span>
                  <span className="text-sm font-bold text-emerald-700 dark:text-emerald-400">
                    {eosbResult.payableAward.toLocaleString()} {eosbResult.currency}
                  </span>
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
};
