import React from 'react';
import { FileCheck2, Receipt } from 'lucide-react';
import { AdminClaimRecord, AdminDocumentRecord } from '../../api/client';
import { Badge, BadgeTone } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card, CardContent, CardHeader } from '../ui/Card';
import { EmptyState } from '../ui/StateNotice';

interface ClaimsAndVaultSectionProps {
  isArabic: boolean;
  claims: AdminClaimRecord[];
  documents: AdminDocumentRecord[];
  onDecideClaim: (claimId: string, decision: 'APPROVED' | 'REJECTED') => Promise<void>;
  onSendExpiryReminders: () => Promise<void>;
  onVerifyDocument: (docId: string, status: 'VERIFIED' | 'REJECTED') => Promise<void>;
}

function statusBadgeTone(status: string): BadgeTone {
  if (status === 'APPROVED' || status === 'VERIFIED') return 'success';
  if (status === 'REJECTED') return 'danger';
  if (status.includes('PENDING')) return 'warning';
  return 'neutral';
}

export const ClaimsAndVaultSection: React.FC<ClaimsAndVaultSectionProps> = ({
  isArabic,
  claims,
  documents,
  onDecideClaim,
  onSendExpiryReminders,
  onVerifyDocument,
}) => {
  return (
    <div className="space-y-6">
      {/* Reimbursement Claims & Allowances Approval Queue */}
      <Card>
        <CardHeader
          title={
            isArabic
              ? 'مطالبات التعويضات والبدلات (M11)'
              : 'Reimbursement Claims & Allowances (Medical, Insurance, Petrol, Wi-Fi)'
          }
          subtitle={
            isArabic
              ? 'تتم إضافة المطالبات المعتمدة تلقائياً إلى مسير الرواتب الشهري كبدلات غير خاضعة للضريبة.'
              : 'Approved claims are automatically added to the employee’s period payroll run and payslip.'
          }
          action={
            <Badge tone="info" className="tabular-nums">
              {claims.length} {isArabic ? 'مطالبة' : 'Claims'}
            </Badge>
          }
        />

        <CardContent>
          {claims.length === 0 ? (
            <EmptyState
              icon={<Receipt size={20} />}
              title={
                isArabic
                  ? 'لا توجد مطالبات تعويض مسجلة حالياً.'
                  : 'No reimbursement claims submitted yet.'
              }
            />
          ) : (
            <>
              {/* Mobile Cards (< md) */}
              <div className="md:hidden space-y-3">
                {claims.map((claim) => {
                  const isPending =
                    claim.status === 'PENDING_MANAGER' || claim.status === 'PENDING_HR';
                  return (
                    <div
                      key={`mobile-claim-${claim.id}`}
                      className="rounded-xl border border-line bg-surface-subtle/60 p-4 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-ink-primary truncate">
                            {claim.employee?.fullName || claim.userId}
                          </p>
                          <p className="text-xs font-semibold text-brand-600 dark:text-brand-400">
                            {claim.category} · <span className="font-mono tabular-nums">{claim.period}</span>
                          </p>
                        </div>
                        <Badge tone={statusBadgeTone(claim.status)}>{claim.status}</Badge>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-line text-xs">
                        <span className="font-mono font-bold text-ink-primary tabular-nums">
                          {claim.amountSar.toFixed(2)} SAR
                        </span>
                        <div className="flex items-center gap-2">
                          {claim.isPrivateMedical && (
                            <Badge tone="brand">
                              {isArabic ? 'خاص بالموارد البشرية' : 'DIRECT-TO-HR PRIVATE'}
                            </Badge>
                          )}
                          <a
                            href={claim.receiptUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="text-sky-700 dark:text-sky-300 underline font-semibold"
                          >
                            {claim.receiptFileName || (isArabic ? 'عرض الإيصال' : 'View Receipt')}
                          </a>
                        </div>
                      </div>

                      {isPending && (
                        <div className="flex items-center justify-end gap-2 pt-1">
                          <Button
                            size="sm"
                            className="bg-emerald-700 hover:bg-emerald-800 text-white"
                            onClick={() => void onDecideClaim(claim.id, 'APPROVED')}
                          >
                            {isArabic ? 'اعتماد' : 'Approve'}
                          </Button>
                          <Button
                            size="sm"
                            variant="danger"
                            onClick={() => void onDecideClaim(claim.id, 'REJECTED')}
                          >
                            {isArabic ? 'رفض' : 'Reject'}
                          </Button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Desktop Table (>= md) */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-start border-collapse">
                  <thead>
                    <tr className="border-b border-line bg-surface-subtle text-[11px] font-bold text-ink-muted uppercase tracking-wider">
                      <th className="py-2.5 px-3 text-start">{isArabic ? 'الموظف' : 'Employee'}</th>
                      <th className="py-2.5 px-3 text-start">{isArabic ? 'الفئة' : 'Category'}</th>
                      <th className="py-2.5 px-3 text-start">{isArabic ? 'الفترة' : 'Period'}</th>
                      <th className="py-2.5 px-3 text-start">{isArabic ? 'المبلغ' : 'Amount'}</th>
                      <th className="py-2.5 px-3 text-start">{isArabic ? 'الخصوصية / الإيصال' : 'Privacy / Receipt'}</th>
                      <th className="py-2.5 px-3 text-start">{isArabic ? 'الحالة' : 'Status'}</th>
                      <th className="py-2.5 px-3 text-end">{isArabic ? 'الإجراءات' : 'Actions'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line text-xs">
                    {claims.map((claim) => {
                      const isPending =
                        claim.status === 'PENDING_MANAGER' || claim.status === 'PENDING_HR';
                      return (
                        <tr key={claim.id} className="hover:bg-surface-subtle/60 transition-colors">
                          <td className="py-3 px-3 font-semibold text-ink-primary">
                            {claim.employee?.fullName || claim.userId}
                          </td>
                          <td className="py-3 px-3 font-bold text-brand-600 dark:text-brand-400">
                            {claim.category}
                          </td>
                          <td className="py-3 px-3 font-mono tabular-nums text-ink-secondary">
                            {claim.period}
                          </td>
                          <td className="py-3 px-3 font-mono font-bold tabular-nums text-ink-primary">
                            {claim.amountSar.toFixed(2)} SAR
                          </td>
                          <td className="py-3 px-3">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {claim.isPrivateMedical && (
                                <Badge tone="brand">
                                  {isArabic ? 'خاص بالموارد البشرية' : 'DIRECT-TO-HR PRIVATE'}
                                </Badge>
                              )}
                              <a
                                href={claim.receiptUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="text-sky-700 dark:text-sky-300 underline font-semibold"
                              >
                                {claim.receiptFileName || (isArabic ? 'عرض الإيصال' : 'View Receipt')}
                              </a>
                            </div>
                          </td>
                          <td className="py-3 px-3">
                            <Badge tone={statusBadgeTone(claim.status)}>{claim.status}</Badge>
                          </td>
                          <td className="py-3 px-3 text-end">
                            {isPending && (
                              <div className="inline-flex items-center justify-end gap-1.5">
                                <Button
                                  size="sm"
                                  className="bg-emerald-700 hover:bg-emerald-800 text-white"
                                  onClick={() => void onDecideClaim(claim.id, 'APPROVED')}
                                >
                                  {isArabic ? 'اعتماد' : 'Approve'}
                                </Button>
                                <Button
                                  size="sm"
                                  variant="danger"
                                  onClick={() => void onDecideClaim(claim.id, 'REJECTED')}
                                >
                                  {isArabic ? 'رفض' : 'Reject'}
                                </Button>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* Personal Document Vault & Expiry Verification */}
      <Card>
        <CardHeader
          title={
            isArabic
              ? 'خزنة المستندات الشخصية وتتبع انتهاء الصلاحية (M11.5)'
              : 'Personal Document Vault & Expiry Compliance (Iqama, Passport, Insurance)'
          }
          subtitle={
            isArabic
              ? 'تحقق من مستندات الهوية والتأمين الطبي وأرسل تذكيرات انتهاء الصلاحية.'
              : 'Verify employee compliance documents and dispatch automated expiry alerts.'
          }
          action={
            <Button variant="navy" size="sm" onClick={() => void onSendExpiryReminders()}>
              {isArabic ? 'إرسال تذكيرات الانتهاء (60 يوماً)' : 'Send Expiry Reminders (60d)'}
            </Button>
          }
        />

        <CardContent>
          {documents.length === 0 ? (
            <EmptyState
              icon={<FileCheck2 size={20} />}
              title={
                isArabic
                  ? 'لا توجد مستندات مرفوعة في الخزنة بعد.'
                  : 'No personal compliance documents uploaded yet.'
              }
            />
          ) : (
            <>
              {/* Mobile Cards (< md) */}
              <div className="md:hidden space-y-3">
                {documents.map((doc) => (
                  <div
                    key={`mobile-doc-${doc.id}`}
                    className="rounded-xl border border-line bg-surface-subtle/60 p-4 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-ink-primary truncate">
                          {doc.employee?.fullName || doc.userId}
                        </p>
                        <p className="text-xs font-mono font-semibold text-ink-secondary">
                          {doc.documentType}
                        </p>
                      </div>
                      <Badge tone={statusBadgeTone(doc.status)}>{doc.status}</Badge>
                    </div>

                    <div className="text-xs space-y-1">
                      <div>
                        <a
                          href={doc.fileUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="font-semibold text-sky-700 dark:text-sky-300 underline"
                        >
                          {doc.title}
                        </a>
                        {doc.documentNumber ? ` (${doc.documentNumber})` : ''}
                      </div>
                      <div className="flex items-center gap-2 font-mono tabular-nums text-ink-secondary">
                        <span>{doc.expiryDateIso || '—'}</span>
                        {doc.isExpiringSoon && (
                          <Badge tone="warning">
                            {isArabic ? `متبقي ${doc.daysUntilExpiry} يوم` : `${doc.daysUntilExpiry}d left`}
                          </Badge>
                        )}
                      </div>
                    </div>

                    {doc.status === 'PENDING_VERIFICATION' && (
                      <div className="flex items-center justify-end gap-2 pt-1 border-t border-line">
                        <Button
                          size="sm"
                          className="bg-emerald-700 hover:bg-emerald-800 text-white"
                          onClick={() => void onVerifyDocument(doc.id, 'VERIFIED')}
                        >
                          {isArabic ? 'توثيق' : 'Verify'}
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() => void onVerifyDocument(doc.id, 'REJECTED')}
                        >
                          {isArabic ? 'رفض' : 'Reject'}
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {/* Desktop Table (>= md) */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-start border-collapse">
                  <thead>
                    <tr className="border-b border-line bg-surface-subtle text-[11px] font-bold text-ink-muted uppercase tracking-wider">
                      <th className="py-2.5 px-3 text-start">{isArabic ? 'الموظف' : 'Employee'}</th>
                      <th className="py-2.5 px-3 text-start">{isArabic ? 'نوع المستند' : 'Document Type'}</th>
                      <th className="py-2.5 px-3 text-start">{isArabic ? 'العنوان / الرقم' : 'Title / Number'}</th>
                      <th className="py-2.5 px-3 text-start">{isArabic ? 'تاريخ الانتهاء' : 'Expiry Date'}</th>
                      <th className="py-2.5 px-3 text-start">{isArabic ? 'الحالة' : 'Status'}</th>
                      <th className="py-2.5 px-3 text-end">{isArabic ? 'التوثيق' : 'Verify'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line text-xs">
                    {documents.map((doc) => (
                      <tr key={doc.id} className="hover:bg-surface-subtle/60 transition-colors">
                        <td className="py-3 px-3 font-semibold text-ink-primary">
                          {doc.employee?.fullName || doc.userId}
                        </td>
                        <td className="py-3 px-3 font-mono font-bold text-ink-secondary">
                          {doc.documentType}
                        </td>
                        <td className="py-3 px-3">
                          <a
                            href={doc.fileUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="font-semibold text-sky-700 dark:text-sky-300 underline"
                          >
                            {doc.title}
                          </a>
                          {doc.documentNumber ? ` (${doc.documentNumber})` : ''}
                        </td>
                        <td className="py-3 px-3 font-mono tabular-nums text-ink-secondary">
                          <span>{doc.expiryDateIso || '—'}</span>
                          {doc.isExpiringSoon && (
                            <Badge tone="warning" className="ms-1.5">
                              {isArabic ? `متبقي ${doc.daysUntilExpiry} يوم` : `${doc.daysUntilExpiry}d left`}
                            </Badge>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          <Badge tone={statusBadgeTone(doc.status)}>{doc.status}</Badge>
                        </td>
                        <td className="py-3 px-3 text-end">
                          {doc.status === 'PENDING_VERIFICATION' && (
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <Button
                                size="sm"
                                className="bg-emerald-700 hover:bg-emerald-800 text-white"
                                onClick={() => void onVerifyDocument(doc.id, 'VERIFIED')}
                              >
                                {isArabic ? 'توثيق' : 'Verify'}
                              </Button>
                              <Button
                                size="sm"
                                variant="danger"
                                onClick={() => void onVerifyDocument(doc.id, 'REJECTED')}
                              >
                                {isArabic ? 'رفض' : 'Reject'}
                              </Button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
};
