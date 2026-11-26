import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Lock,
  PlugZap,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { AdminEmployee } from '../data/mockAdminData';
import {
  AdminClaimRecord,
  AdminDocumentRecord,
  decideAdminClaim,
  fetchAdminClaims,
  fetchAdminDocuments,
  fetchIntegrationConfigs,
  fetchPayrollRuns,
  IntegrationConfigItem,
  lockPayrollRunApi,
  PayrollRunRecord,
  PayrollSummary,
  preparePayrollRunApi,
  retryFailedIntegrations,
  reviewPayrollRunApi,
  sendDocumentExpiryReminders,
  testIntegrationConnection,
  toggleIntegrationProvider,
  verifyAdminDocument,
} from '../api/client';
import {
  auditPayrollAnomalies,
  calculateEosb,
  EosbResult,
  PayrollAnomalyReport,
} from '../api/copilotApi';

interface PayrollViewProps {
  onExportWps: (month?: string) => void;
  isArabic: boolean;
  employees: AdminEmployee[];
  payroll: PayrollSummary;
}

export const PayrollView: React.FC<PayrollViewProps> = ({
  onExportWps,
  isArabic,
  employees,
  payroll,
}) => {
  const { totals } = payroll;
  const defaultPeriod = `${new Date().getFullYear()}-${String(
    new Date().getMonth() + 1,
  ).padStart(2, '0')}`;
  const [selectedPeriod, setSelectedPeriod] = useState(defaultPeriod);
  const [runs, setRuns] = useState<PayrollRunRecord[]>([]);
  const [integrations, setIntegrations] = useState<IntegrationConfigItem[]>([]);
  const [claims, setClaims] = useState<AdminClaimRecord[]>([]);
  const [documents, setDocuments] = useState<AdminDocumentRecord[]>([]);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState(false);
  const [auditingAnomaly, setAuditingAnomaly] = useState(false);
  const [anomalyReport, setAnomalyReport] = useState<PayrollAnomalyReport | null>(null);
  const [eosbCountry, setEosbCountry] = useState<'SA' | 'AE'>('SA');
  const [eosbTermType, setEosbTermType] = useState<'TERMINATION' | 'RESIGNATION'>('TERMINATION');
  const [eosbBasic, setEosbBasic] = useState('8000');
  const [eosbTotal, setEosbTotal] = useState('10000');
  const [eosbYears, setEosbYears] = useState('5');
  const [eosbResult, setEosbResult] = useState<EosbResult | null>(null);
  const runsSeqRef = useRef(0);
  const auditSeqRef = useRef(0);

  const upsertRunRecord = (record: PayrollRunRecord | null | undefined) => {
    if (!record || !record.id) return;
    setRuns((prev) => {
      const idx = prev.findIndex((r) => r.id === record.id || r.period === record.period);
      if (idx === -1) return [record, ...prev];
      const next = [...prev];
      next[idx] = record;
      return next;
    });
  };

  const loadPhase11Data = async () => {
    const seq = ++runsSeqRef.current;
    const [runList, intData, claimList, docList] = await Promise.all([
      fetchPayrollRuns().catch(() => null),
      fetchIntegrationConfigs().catch(() => ({ configs: [] as IntegrationConfigItem[], outboxSummary: [] })),
      fetchAdminClaims().catch(() => [] as AdminClaimRecord[]),
      fetchAdminDocuments().catch(() => [] as AdminDocumentRecord[]),
    ]);
    if (runsSeqRef.current !== seq) return;
    if (Array.isArray(runList)) {
      setRuns(runList);
    }
    setIntegrations(intData.configs || []);
    setClaims(claimList);
    setDocuments(docList);
  };

  useEffect(() => {
    void loadPhase11Data();
  }, []);

  const activeRun = runs.find((r) => r.period === selectedPeriod) || null;
  const displayTotals = activeRun?.totals ?? totals;
  const ledgerRows =
    activeRun?.payslips && activeRun.payslips.length > 0
      ? activeRun.payslips.map((slip) => ({
          id: slip.id,
          employeeId: slip.employee.employeeId,
          nationalOrIqamaId: slip.employee.nationalOrIqamaId || '—',
          name: slip.employee.name,
          basicSalarySar: slip.earnings.basicSalarySar,
          housingAllowanceSar: slip.earnings.housingAllowanceSar,
          gosiEmployeeDeductionSar: slip.deductions.gosiEmployeeShareSar,
          netSalarySar: slip.netSalarySar,
        }))
      : employees.map((emp) => ({
          id: emp.id,
          employeeId: emp.employeeId,
          nationalOrIqamaId: emp.nationalOrIqamaId,
          name: emp.name,
          basicSalarySar: emp.basicSalarySar,
          housingAllowanceSar: emp.housingAllowanceSar,
          gosiEmployeeDeductionSar: emp.gosiEmployeeDeductionSar,
          netSalarySar: emp.netSalarySar,
        }));

  const handlePrepare = async () => {
    if (!selectedPeriod) return;
    runsSeqRef.current += 1;
    setBusyAction(true);
    setStatusBanner(null);
    try {
      const prepared = await preparePayrollRunApi(selectedPeriod);
      upsertRunRecord(prepared);
      await loadPhase11Data();
      upsertRunRecord(prepared);
      setStatusBanner(
        isArabic
          ? `تم إعداد مسير الرواتب للفترة ${selectedPeriod} بنجاح.`
          : `Payroll run for ${selectedPeriod} prepared with GOSI & unpaid leave snapshots.`,
      );
    } catch (err: any) {
      setStatusBanner(err?.message || 'Failed to prepare payroll run.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleReview = async () => {
    if (!activeRun) return;
    runsSeqRef.current += 1;
    setBusyAction(true);
    setStatusBanner(null);
    try {
      const reviewed = await reviewPayrollRunApi(activeRun.id);
      upsertRunRecord(reviewed);
      await loadPhase11Data();
      upsertRunRecord(reviewed);
      setStatusBanner(
        isArabic
          ? `تمت مراجعة مسير الرواتب للفترة ${selectedPeriod}.`
          : `Payroll run for ${selectedPeriod} marked as REVIEWED.`,
      );
    } catch (err: any) {
      setStatusBanner(err?.message || 'Failed to review payroll run.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleLock = async () => {
    if (!activeRun) return;
    runsSeqRef.current += 1;
    setBusyAction(true);
    setStatusBanner(null);
    try {
      const locked = await lockPayrollRunApi(activeRun.id);
      upsertRunRecord(locked);
      await loadPhase11Data();
      upsertRunRecord(locked);
      setStatusBanner(
        isArabic
          ? `تم قفل واعتماد مسير الرواتب للفترة ${selectedPeriod} نهائياً.`
          : `Payroll run for ${selectedPeriod} is now LOCKED and immutable.`,
      );
    } catch (err: any) {
      setStatusBanner(err?.message || 'Failed to lock payroll run.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleToggleProvider = async (
    provider: 'TEAMS' | 'OUTLOOK' | 'ENTRA_SSO',
    enabled: boolean,
  ) => {
    try {
      await toggleIntegrationProvider(provider, enabled);
      await loadPhase11Data();
    } catch (err: any) {
      setStatusBanner(err?.message || 'Failed to update integration config.');
    }
  };

  const handleTestProvider = async (
    provider: 'TEAMS' | 'OUTLOOK' | 'ENTRA_SSO',
  ) => {
    try {
      const res = await testIntegrationConnection(provider);
      setStatusBanner(res.message);
      await loadPhase11Data();
    } catch (err: any) {
      setStatusBanner(err?.message || 'Connection test failed.');
    }
  };

  const handleRetryOutbox = async () => {
    try {
      const res = await retryFailedIntegrations();
      setStatusBanner(
        `Retried ${res.retriedCount} queued event(s); ${res.deliveredCount} delivered.`,
      );
      await loadPhase11Data();
    } catch (err: any) {
      setStatusBanner(err?.message || 'Retry failed.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Mudad WPS Action Card */}
      <div className="p-5 sm:p-6 rounded-2xl bg-gradient-to-r from-macq-navy via-macq-dark to-slate-900 text-white border border-white/10 shadow-lg flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-ping flex-shrink-0" />
            <h2 className="font-extrabold text-base sm:text-lg text-white">
              {isArabic
                ? 'نظام حماية الأجور السعودي (منصة مدد)'
                : 'Saudi Wage Protection System (Mudad WPS)'}
            </h2>
          </div>
          <p className="text-xs text-slate-300 max-w-2xl leading-relaxed">
            {isArabic
              ? 'توليد وتصدير ملف مسير الرواتب المعتمد من وزارة الموارد البشرية والتنمية الاجتماعية والبنك المركزي السعودي (ساما)'
              : 'Direct integration file conforming to Saudi Ministry of Human Resources and SAMA banking standards.'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => onExportWps(selectedPeriod)}
          className="w-full sm:w-auto flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-macq-orange hover:bg-macq-orange/90 text-white font-bold text-xs shadow-lg shadow-macq-orange/25 transition-all flex-shrink-0"
        >
          <Download size={16} />
          <span>
            {isArabic ? 'تحميل ملف مدد (WPS CSV)' : 'Download Mudad WPS File'}
          </span>
        </button>
      </div>

      {statusBanner && (
        <div className="p-3.5 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-xs font-semibold text-blue-900 dark:text-blue-200 flex items-center justify-between">
          <span>{statusBanner}</span>
          <button
            type="button"
            onClick={() => setStatusBanner(null)}
            className="text-blue-500 hover:underline ml-4"
          >
            {isArabic ? 'إغلاق' : 'Dismiss'}
          </button>
        </div>
      )}

      {/* Phase 11 (M8): Period Payroll Run Approval & Lock Pipeline */}
      <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-macq-cardDark border border-slate-200 dark:border-macq-borderDark/60 shadow-sm flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ShieldCheck size={18} className="text-emerald-500" />
            <h3 className="font-extrabold text-sm text-slate-900 dark:text-white">
              {isArabic
                ? 'دورة اعتماد وقفل مسير الرواتب الشهري (M8)'
                : 'Period Payroll Run Approval & Lock Pipeline'}
            </h3>
            {activeRun && (
              <span
                className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                  activeRun.status === 'LOCKED'
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : activeRun.status === 'REVIEWED'
                      ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                      : 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300'
                }`}
              >
                {activeRun.status}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {isArabic
              ? 'إعداد اللقطة الشهرية (الأساسي، البدلات، التأمينات، الإجازات غير المدفوعة) ثم المراجعة والقفل النهائي غير القابل للتعديل.'
              : 'Snapshots salaries, GOSI caps, and approved unpaid leaves. Locked periods are immutable.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
          <input
            type="month"
            aria-label="Payroll Period"
            value={selectedPeriod}
            onChange={(e) => {
              auditSeqRef.current += 1;
              setAuditingAnomaly(false);
              setSelectedPeriod(e.target.value);
              setAnomalyReport(null);
            }}
            className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 text-xs font-mono text-slate-900 dark:text-white"
          />
          <button
            type="button"
            disabled={busyAction || !selectedPeriod || activeRun?.status === 'LOCKED'}
            onClick={handlePrepare}
            className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold disabled:opacity-40"
          >
            {isArabic ? '1. إعداد المسير' : '1. Prepare Run'}
          </button>
          <button
            type="button"
            disabled={
              busyAction || !activeRun || activeRun.status === 'LOCKED'
            }
            onClick={handleReview}
            className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold flex items-center gap-1 disabled:opacity-40"
          >
            <CheckCircle2 size={14} />
            <span>{isArabic ? '2. مراجعة' : '2. Review'}</span>
          </button>
          <button
            type="button"
            disabled={
              busyAction || !activeRun || activeRun.status !== 'REVIEWED'
            }
            onClick={handleLock}
            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1 disabled:opacity-40"
          >
            <Lock size={14} />
            <span>{isArabic ? '3. قفل نهائي' : '3. Lock Period'}</span>
          </button>
        </div>
      </div>

      {/* Summary KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-xl bg-white dark:bg-macq-cardDark border border-slate-200 dark:border-macq-borderDark/60 shadow-sm">
          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block mb-1">
            {isArabic ? 'إجمالي الراتب الأساسي' : 'Total Basic Salaries'}
          </span>
          <span className="text-xl font-black text-slate-900 dark:text-white">
            {displayTotals.totalBasicSar.toLocaleString()}{' '}
            <span className="text-xs font-semibold text-slate-400">SAR</span>
          </span>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-macq-cardDark border border-slate-200 dark:border-macq-borderDark/60 shadow-sm">
          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block mb-1">
            {isArabic ? 'بدلات السكن والنقل' : 'Housing & Transport'}
          </span>
          <span className="text-xl font-black text-slate-900 dark:text-white">
            {(
              displayTotals.totalHousingSar + displayTotals.totalTransportSar
            ).toLocaleString()}{' '}
            <span className="text-xs font-semibold text-slate-400">SAR</span>
          </span>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-macq-cardDark border border-slate-200 dark:border-macq-borderDark/60 shadow-sm">
          <span className="text-[11px] font-bold text-rose-500 uppercase tracking-wider block mb-1">
            {isArabic
              ? 'استقطاعات التأمينات (الموظفون 9.75%)'
              : 'GOSI Employee Share (9.75%)'}
          </span>
          <span className="text-xl font-black text-rose-600 dark:text-rose-400">
            {displayTotals.totalGosiEmployeeSar.toLocaleString()}{' '}
            <span className="text-xs font-semibold text-slate-400">SAR</span>
          </span>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-macq-cardDark border border-slate-200 dark:border-macq-borderDark/60 shadow-sm">
          <span className="text-[11px] font-bold text-emerald-500 uppercase tracking-wider block mb-1">
            {isArabic ? 'صافي مسير الرواتب المودع' : 'Net Disbursed via Bank'}
          </span>
          <span className="text-xl font-black text-emerald-600 dark:text-emerald-400">
            {displayTotals.totalNetDisbursedSar.toLocaleString()}{' '}
            <span className="text-xs font-semibold text-slate-400">SAR</span>
          </span>
        </div>
      </div>

      {/* WPS File Preview Container */}
      <div className="p-4 sm:p-6 rounded-2xl bg-white dark:bg-macq-cardDark border border-slate-200 dark:border-macq-borderDark/60 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div className="flex items-center gap-2">
            <FileSpreadsheet size={18} className="text-macq-orange" />
            <h3 className="font-extrabold text-sm sm:text-base text-slate-900 dark:text-white">
              {isArabic
                ? 'معاينة سجلات مسير الرواتب المعتمدة'
                : 'Mudad WPS Payroll Ledger Preview'}
            </h3>
          </div>
          <span className="text-[11px] text-slate-400 font-mono">
            EST_ID: 7001928374 • SAMA COMPLIANT
          </span>
        </div>

        {/* Mobile Responsive Payroll Cards (< md) */}
        <div className="md:hidden space-y-3">
          {ledgerRows.map((emp) => (
            <div
              key={`mobile-pay-${emp.id}`}
              className="p-4 rounded-xl bg-slate-50 dark:bg-macq-surfaceDark/60 border border-slate-200/70 dark:border-slate-800 space-y-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-bold text-slate-900 dark:text-white">
                    {emp.name}
                  </p>
                  <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    {emp.employeeId} • ID: {emp.nationalOrIqamaId}
                  </p>
                </div>
                <span className="text-xs font-black font-mono text-emerald-600 dark:text-emerald-400">
                  {emp.netSalarySar.toLocaleString()} SAR
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-200/60 dark:border-slate-800 text-[11px] font-mono">
                <div>
                  <span className="text-slate-400 font-sans block text-[10px]">
                    {isArabic ? 'الأساسي' : 'Basic'}
                  </span>
                  <span className="text-slate-800 dark:text-slate-200">
                    {emp.basicSalarySar.toLocaleString()}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 font-sans block text-[10px]">
                    {isArabic ? 'السكن' : 'Housing'}
                  </span>
                  <span className="text-slate-800 dark:text-slate-200">
                    {emp.housingAllowanceSar.toLocaleString()}
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 font-sans block text-[10px]">
                    {isArabic ? 'التأمينات' : 'GOSI'}
                  </span>
                  <span className="text-rose-500">
                    -{emp.gosiEmployeeDeductionSar.toLocaleString()}
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Desktop Structured Table (md+) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left rtl:text-right text-xs border-collapse min-w-[700px]">
            <thead>
              <tr className="border-b border-slate-200 dark:border-zinc-800 text-slate-500 dark:text-zinc-400 font-bold uppercase tracking-wider bg-slate-50/70 dark:bg-zinc-950/40">
                <th className="py-3 px-3">RECORD_TYPE</th>
                <th className="py-3 px-3">EMPLOYEE_ID</th>
                <th className="py-3 px-3">NATIONAL_ID / IQAMA</th>
                <th className="py-3 px-3">NAME</th>
                <th className="py-3 px-3">BASIC_SALARY</th>
                <th className="py-3 px-3">HOUSING</th>
                <th className="py-3 px-3">GOSI_DEDUCTION</th>
                <th className="py-3 px-3 text-right rtl:text-left">NET_DISBURSED</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-zinc-800/60 font-mono text-[11px] text-slate-800 dark:text-zinc-300">
              {ledgerRows.map((emp) => (
                <tr key={emp.id} className="hover:bg-slate-50/80 dark:hover:bg-zinc-800/40">
                  <td className="py-3 px-3 font-bold text-macq-orange">WPS</td>
                  <td className="py-3 px-3 font-semibold">{emp.employeeId}</td>
                  <td className="py-3 px-3">{emp.nationalOrIqamaId}</td>
                  <td className="py-3 px-3 font-sans font-semibold text-slate-900 dark:text-white">
                    {emp.name}
                  </td>
                  <td className="py-3 px-3">{emp.basicSalarySar.toFixed(2)}</td>
                  <td className="py-3 px-3">{emp.housingAllowanceSar.toFixed(2)}</td>
                  <td className="py-3 px-3 text-rose-500">
                    -{emp.gosiEmployeeDeductionSar.toFixed(2)}
                  </td>
                  <td className="py-3 px-3 font-bold text-emerald-600 dark:text-emerald-400 text-right rtl:text-left">
                    {emp.netSalarySar.toFixed(2)} SAR
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Phase 11 (M7.7): Microsoft 365 & Enterprise Integrations Panel */}
      {integrations.length > 0 && (
        <div className="p-4 sm:p-6 rounded-2xl bg-white dark:bg-macq-cardDark border border-slate-200 dark:border-macq-borderDark/60 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <PlugZap size={18} className="text-macq-orange" />
              <h3 className="font-extrabold text-sm sm:text-base text-slate-900 dark:text-white">
                {isArabic
                  ? 'تكاملات مايكروسوفت 365 والمؤسسة (M7.3–M7.7)'
                  : 'Microsoft 365 & Enterprise Integrations (Teams, Outlook, Entra ID)'}
              </h3>
            </div>
            <button
              type="button"
              onClick={handleRetryOutbox}
              className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5"
            >
              <RefreshCw size={13} />
              <span>
                {isArabic
                  ? 'إعادة محاولة المهام الفاشلة'
                  : 'Retry Queued Outbox'}
              </span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {integrations.map((cfg) => (
              <div
                key={cfg.provider}
                className="p-4 rounded-xl bg-slate-50 dark:bg-zinc-900/60 border border-slate-200/80 dark:border-zinc-800 space-y-2"
              >
                <div className="flex items-center justify-between">
                  <span className="font-extrabold text-xs text-slate-900 dark:text-white">
                    {cfg.provider}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      cfg.enabled
                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : 'bg-slate-200 text-slate-600 dark:bg-zinc-800 dark:text-zinc-400'
                    }`}
                  >
                    {cfg.enabled ? 'ENABLED' : 'DISABLED'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                  {cfg.lastErrorMessage
                    ? `Last error: ${cfg.lastErrorMessage}`
                    : cfg.lastSuccessAt
                      ? `Last OK: ${new Date(cfg.lastSuccessAt).toLocaleTimeString()}`
                      : 'Ready for dispatch'}
                </p>
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      handleToggleProvider(cfg.provider, !cfg.enabled)
                    }
                    className="px-2.5 py-1 rounded-md border border-slate-300 dark:border-zinc-700 text-[11px] font-bold text-slate-700 dark:text-slate-200"
                  >
                    {cfg.enabled ? 'Disable' : 'Enable'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleTestProvider(cfg.provider)}
                    className="px-2.5 py-1 rounded-md bg-macq-navy text-white text-[11px] font-bold"
                  >
                    Test Connection
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Phase 12 (M11.1–M11.4): Reimbursement Claims & Allowances Approval Queue */}
      <div className="p-4 sm:p-6 rounded-2xl bg-white dark:bg-macq-cardDark border border-slate-200 dark:border-macq-borderDark/60 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-extrabold text-sm sm:text-base text-slate-900 dark:text-white">
              {isArabic
                ? 'مطالبات التعويضات والبدلات (المرحلة 12 — M11)'
                : 'Reimbursement Claims & Allowances (Medical, Insurance, Petrol, Wi-Fi)'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isArabic
                ? 'تتم إضافة المطالبات المعتمدة تلقائياً إلى مسير الرواتب الشهري كبدلات غير خاضعة للضريبة.'
                : 'Approved claims are automatically added to the employee’s period payroll run and payslip.'}
            </p>
          </div>
          <span className="px-2.5 py-1 rounded-full bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 text-xs font-extrabold">
            {claims.length} {isArabic ? 'مطالبة' : 'Claims'}
          </span>
        </div>

        {claims.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
            {isArabic
              ? 'لا توجد مطالبات تعويض مسجلة حالياً.'
              : 'No reimbursement claims submitted yet.'}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left rtl:text-right border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-zinc-800 text-[11px] font-extrabold text-slate-400 uppercase">
                  <th className="py-2.5 px-3">Employee</th>
                  <th className="py-2.5 px-3">Category</th>
                  <th className="py-2.5 px-3">Period</th>
                  <th className="py-2.5 px-3">Amount</th>
                  <th className="py-2.5 px-3">Privacy / Receipt</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3 text-right rtl:text-left">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-zinc-800/60 text-xs">
                {claims.map((claim) => (
                  <tr key={claim.id} className="hover:bg-slate-50/70 dark:hover:bg-zinc-800/40">
                    <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-white">
                      {claim.employee?.fullName || claim.userId}
                    </td>
                    <td className="py-2.5 px-3 font-bold text-macq-orange">
                      {claim.category}
                    </td>
                    <td className="py-2.5 px-3 font-mono">{claim.period}</td>
                    <td className="py-2.5 px-3 font-mono font-bold">
                      {claim.amountSar.toFixed(2)} SAR
                    </td>
                    <td className="py-2.5 px-3 space-x-1.5">
                      {claim.isPrivateMedical && (
                        <span className="px-2 py-0.5 rounded bg-purple-100 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 text-[10px] font-bold">
                          DIRECT-TO-HR PRIVATE
                        </span>
                      )}
                      <a
                        href={claim.receiptUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-blue-600 dark:text-blue-400 underline font-semibold"
                      >
                        {claim.receiptFileName || 'View Receipt'}
                      </a>
                    </td>
                    <td className="py-2.5 px-3 font-bold">{claim.status}</td>
                    <td className="py-2.5 px-3 text-right rtl:text-left space-x-1.5">
                      {(claim.status === 'PENDING_MANAGER' ||
                        claim.status === 'PENDING_HR') && (
                        <>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await decideAdminClaim(
                                  claim.id,
                                  'APPROVED',
                                  'Approved in HR Admin Console',
                                );
                                await loadPhase11Data();
                              } catch (err: any) {
                                setStatusBanner(err?.message || 'Failed to approve claim.');
                              }
                            }}
                            className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold"
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await decideAdminClaim(
                                  claim.id,
                                  'REJECTED',
                                  'Rejected in HR Admin Console',
                                );
                                await loadPhase11Data();
                              } catch (err: any) {
                                setStatusBanner(err?.message || 'Failed to reject claim.');
                              }
                            }}
                            className="px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold"
                          >
                            Reject
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Phase 12 (M11.5): Personal Document Vault & Expiry Verification */}
      <div className="p-4 sm:p-6 rounded-2xl bg-white dark:bg-macq-cardDark border border-slate-200 dark:border-macq-borderDark/60 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-extrabold text-sm sm:text-base text-slate-900 dark:text-white">
              {isArabic
                ? 'خزنة المستندات الشخصية وتتبع انتهاء الصلاحية (M11.5)'
                : 'Personal Document Vault & Expiry Compliance (Iqama, Passport, Insurance)'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isArabic
                ? 'تحقق من مستندات الهوية والتأمين الطبي وأرسل تذكيرات انتهاء الصلاحية.'
                : 'Verify employee compliance documents and dispatch automated expiry alerts.'}
            </p>
          </div>
          <button
            type="button"
            onClick={async () => {
              try {
                const res = await sendDocumentExpiryReminders(60);
                setStatusBanner(
                  `Dispatched ${res.remindersSent} document expiry reminder(s) for documents expiring within 60 days.`,
                );
              } catch (err: any) {
                setStatusBanner(err?.message || 'Failed to send expiry reminders.');
              }
            }}
            className="px-3 py-1.5 rounded-lg bg-macq-navy hover:bg-slate-800 text-white text-xs font-bold"
          >
            {isArabic ? 'إرسال تذكيرات الانتهاء' : 'Send Expiry Reminders (60d)'}
          </button>
        </div>

        {documents.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
            {isArabic
              ? 'لا توجد مستندات مرفوعة في الخزنة بعد.'
              : 'No personal compliance documents uploaded yet.'}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left rtl:text-right border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-zinc-800 text-[11px] font-extrabold text-slate-400 uppercase">
                  <th className="py-2.5 px-3">Employee</th>
                  <th className="py-2.5 px-3">Document Type</th>
                  <th className="py-2.5 px-3">Title / Number</th>
                  <th className="py-2.5 px-3">Expiry Date</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3 text-right rtl:text-left">Verify</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-zinc-800/60 text-xs">
                {documents.map((doc) => (
                  <tr key={doc.id} className="hover:bg-slate-50/70 dark:hover:bg-zinc-800/40">
                    <td className="py-2.5 px-3 font-semibold text-slate-900 dark:text-white">
                      {doc.employee?.fullName || doc.userId}
                    </td>
                    <td className="py-2.5 px-3 font-mono font-bold text-slate-700 dark:text-slate-300">
                      {doc.documentType}
                    </td>
                    <td className="py-2.5 px-3">
                      <a
                        href={doc.fileUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="font-semibold text-blue-600 dark:text-blue-400 underline"
                      >
                        {doc.title}
                      </a>
                      {doc.documentNumber ? ` (${doc.documentNumber})` : ''}
                    </td>
                    <td className="py-2.5 px-3 font-mono">
                      {doc.expiryDateIso || '—'}
                      {doc.isExpiringSoon && (
                        <span className="ml-1.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">
                          {doc.daysUntilExpiry}d left
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 font-bold">{doc.status}</td>
                    <td className="py-2.5 px-3 text-right rtl:text-left space-x-1.5">
                      {doc.status === 'PENDING_VERIFICATION' && (
                        <>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await verifyAdminDocument(
                                  doc.id,
                                  'VERIFIED',
                                  'Verified by HR Admin',
                                );
                                await loadPhase11Data();
                              } catch (err: any) {
                                setStatusBanner(err?.message || 'Failed to verify document.');
                              }
                            }}
                            className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold"
                          >
                            Verify
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await verifyAdminDocument(
                                  doc.id,
                                  'REJECTED',
                                  'Please upload a clearer scan',
                                );
                                await loadPhase11Data();
                              } catch (err: any) {
                                setStatusBanner(err?.message || 'Failed to reject document.');
                              }
                            }}
                            className="px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold"
                          >
                            Reject
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Phase 15: Payroll Anomaly Guard & KSA/UAE EOSB Calculator */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {isArabic ? 'فحص شذوذ مسير الرواتب' : 'Payroll Anomaly Guard'}
            </h3>
            <button
              type="button"
              disabled={!activeRun || busyAction || auditingAnomaly}
              onClick={async () => {
                if (!activeRun) return;
                const seq = ++auditSeqRef.current;
                setAuditingAnomaly(true);
                setStatusBanner(null);
                try {
                  const report = await auditPayrollAnomalies(activeRun.id);
                  if (auditSeqRef.current === seq) {
                    setAnomalyReport(report);
                  }
                } catch (err: any) {
                  if (auditSeqRef.current === seq) {
                    setStatusBanner(err?.message || 'Failed to run payroll anomaly audit.');
                  }
                } finally {
                  if (auditSeqRef.current === seq) {
                    setAuditingAnomaly(false);
                  }
                }
              }}
              className="px-3 py-1.5 rounded-lg bg-macq-orange text-white text-xs font-bold disabled:opacity-40"
            >
              {isArabic ? 'تدقيق المسير' : 'Run Anomaly Audit'}
            </button>
          </div>
          {!activeRun && (
            <p className="text-xs text-slate-500">
              {isArabic ? 'قم بإعداد مسير رواتب أولاً لتشغيل التدقيق.' : 'Prepare a payroll run for this period to audit anomalies.'}
            </p>
          )}
          {anomalyReport && (
            <div className="space-y-2 text-xs">
              <p className="font-semibold text-slate-700 dark:text-slate-300">
                {anomalyReport.anomalyCount === 0
                  ? 'No anomalies detected — safe to lock.'
                  : `${anomalyReport.anomalyCount} flag(s) found for ${anomalyReport.period}:`}
              </p>
              {anomalyReport.anomalies.map((a, idx) => (
                <div key={idx} className="rounded-lg p-2 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800">
                  <span className="font-bold">[{a.severity}] {a.employeeName || a.code}: </span>
                  <span>{a.message}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">
            {isArabic ? 'حاسبة مكافأة نهاية الخدمة (السعودية / الإمارات)' : 'KSA & UAE EOSB Calculator'}
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
            <select
              value={eosbCountry}
              onChange={(e) => setEosbCountry(e.target.value as 'SA' | 'AE')}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1.5"
            >
              <option value="SA">KSA (SAR)</option>
              <option value="AE">UAE (AED)</option>
            </select>
            <select
              value={eosbTermType}
              onChange={(e) => setEosbTermType(e.target.value as 'TERMINATION' | 'RESIGNATION')}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1.5"
            >
              <option value="TERMINATION">Termination</option>
              <option value="RESIGNATION">Resignation</option>
            </select>
            <input
              type="number"
              value={eosbBasic}
              onChange={(e) => setEosbBasic(e.target.value)}
              placeholder="Basic"
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1.5"
            />
            <input
              type="number"
              value={eosbTotal}
              onChange={(e) => setEosbTotal(e.target.value)}
              placeholder="Total Wage"
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1.5"
            />
            <input
              type="number"
              value={eosbYears}
              onChange={(e) => setEosbYears(e.target.value)}
              placeholder="Years"
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1.5"
            />
          </div>
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={async () => {
                setStatusBanner(null);
                try {
                  setEosbResult(
                    await calculateEosb({
                      country: eosbCountry,
                      terminationType: eosbTermType,
                      basicSalary: Number(eosbBasic) || 0,
                      totalMonthlyWage: Number(eosbTotal) || 0,
                      yearsOfService: Number(eosbYears) || 0,
                    }),
                  );
                } catch (err: any) {
                  setStatusBanner(err?.message || 'Failed to calculate EOSB.');
                }
              }}
              className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-700 text-white text-xs font-bold"
            >
              {isArabic ? 'احسب المكافأة' : 'Calculate EOSB'}
            </button>
            {eosbResult && (
              <div className="text-right">
                <span className="text-xs text-slate-500 mr-2">Payable:</span>
                <span className="text-sm font-extrabold text-emerald-600 dark:text-emerald-400">
                  {eosbResult.payableAward.toLocaleString()} {eosbResult.currency}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
