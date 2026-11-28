import React, { useId, useState } from 'react';
import {
  Building2,
  MapPin,
  Wifi,
  Radio,
  Plus,
  Trash2,
  Users,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import { AdminBranch } from '../data/mockAdminData';
import { PageHeader } from './ui/PageHeader';
import { Card } from './ui/Card';
import { Button } from './ui/Button';
import { Badge } from './ui/Badge';
import { ModalShell } from './ui/ModalShell';
import { StateNotice, EmptyState } from './ui/StateNotice';
import { FormField, inputClassName } from './ui/FormControls';
import { cn } from './ui/cn';

interface BranchesViewProps {
  isArabic: boolean;
  branches: AdminBranch[];
  onSave: (
    branch: Omit<
      AdminBranch,
      'id' | 'activeEmployeesCount' | 'todayPunchesCount' | 'wifiBssids' | 'bleBeacons'
    >,
    id?: string,
  ) => Promise<void>;
  onDelete?: (id: string) => Promise<void>;
}

export const BranchesView: React.FC<BranchesViewProps> = ({
  isArabic,
  branches,
  onSave,
  onDelete,
}) => {
  const formId = useId();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingBranch, setEditingBranch] = useState<AdminBranch | null>(null);
  const [deletingBranch, setDeletingBranch] = useState<AdminBranch | null>(null);
  const [deletePending, setDeletePending] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [savePending, setSavePending] = useState(false);

  const [formName, setFormName] = useState('');
  const [formNameAr, setFormNameAr] = useState('');
  const [formCode, setFormCode] = useState('');
  const [formCity, setFormCity] = useState('Riyadh');
  const [formLat, setFormLat] = useState('24.7136');
  const [formLng, setFormLng] = useState('46.6753');
  const [formRadius, setFormRadius] = useState(150);

  const handleOpenAdd = () => {
    setEditingBranch(null);
    setValidationError(null);
    setFormName('');
    setFormNameAr('');
    setFormCode('RUH-NEW');
    setFormCity('Riyadh');
    setFormLat('24.7136');
    setFormLng('46.6753');
    setFormRadius(150);
    setIsModalOpen(true);
  };

  const handleOpenEdit = (branch: AdminBranch) => {
    setEditingBranch(branch);
    setValidationError(null);
    setFormName(branch.name);
    setFormNameAr(branch.nameAr);
    setFormCode(branch.code);
    setFormCity(branch.city);
    setFormLat(branch.latitude.toString());
    setFormLng(branch.longitude.toString());
    setFormRadius(branch.geofenceRadiusMeters);
    setIsModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);

    const lat = parseFloat(formLat);
    const lng = parseFloat(formLng);

    if (isNaN(lat) || lat < -90 || lat > 90) {
      setValidationError(
        isArabic
          ? 'خط العرض غير صحيح. يجب أن يكون بين -90 و 90 درجة.'
          : 'Invalid latitude. Must be between -90 and 90 degrees.',
      );
      return;
    }

    if (isNaN(lng) || lng < -180 || lng > 180) {
      setValidationError(
        isArabic
          ? 'خط الطول غير صحيح. يجب أن يكون بين -180 و 180 درجة.'
          : 'Invalid longitude. Must be between -180 and 180 degrees.',
      );
      return;
    }

    if (isNaN(formRadius) || formRadius < 10 || formRadius > 10000) {
      setValidationError(
        isArabic
          ? 'نطاق السياج الجغرافي يجب أن يكون بين 10 و 10,000 متر.'
          : 'Geofence radius must be between 10 and 10,000 meters.',
      );
      return;
    }

    setSavePending(true);
    try {
      await onSave(
        {
          name: formName.trim(),
          nameAr: formNameAr.trim(),
          code: formCode.trim().toUpperCase(),
          city: formCity.trim(),
          address: editingBranch?.address || `${formCity}, Kingdom of Saudi Arabia`,
          latitude: lat,
          longitude: lng,
          geofenceRadiusMeters: formRadius,
        },
        editingBranch?.id,
      );
      setIsModalOpen(false);
    } catch (err: any) {
      setValidationError(
        err?.message ||
          (isArabic ? 'تعذر حفظ بيانات الفرع.' : 'Unable to save branch.'),
      );
    } finally {
      setSavePending(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingBranch || !onDelete) return;
    setDeletePending(true);
    setDeleteError(null);
    try {
      await onDelete(deletingBranch.id);
      setDeletingBranch(null);
      if (editingBranch?.id === deletingBranch.id) {
        setIsModalOpen(false);
      }
    } catch (error) {
      setDeleteError(
        error instanceof Error
          ? error.message
          : isArabic
            ? 'تعذر حذف الفرع.'
            : 'Unable to delete the branch.',
      );
    } finally {
      setDeletePending(false);
    }
  };

  const safeSliderRadius = Number.isFinite(formRadius)
    ? Math.min(10000, Math.max(10, formRadius))
    : 150;

  return (
    <div className="space-y-6">
      <PageHeader
        title={
          isArabic
            ? 'إدارة الفروع والنطاقات الجغرافية'
            : 'Office Branches & Geofence Coordinates'
        }
        subtitle={
          isArabic
            ? 'تحديد مواقع المكاتب الرسمية ونطاق السياج الجغرافي والشبكات اللاسلكية المعتمدة'
            : 'Configured corporate office locations for 6-layer anti-spoofing geofencing'
        }
        actions={
          <Button variant="primary" size="md" onClick={handleOpenAdd}>
            <Plus size={16} aria-hidden="true" />
            <span>{isArabic ? 'إضافة فرع جديد' : 'Add New Branch'}</span>
          </Button>
        }
      />

      {branches.length === 0 ? (
        <Card className="p-6">
          <EmptyState
            icon={<Building2 size={22} aria-hidden="true" />}
            title={isArabic ? 'لا توجد فروع مضافة' : 'No office branches configured'}
            description={
              isArabic
                ? 'أضف أول فرع مكتبي لتحديد إحداثيات GPS ونطاق التحقق الجغرافي.'
                : 'Add your first corporate office branch to set GPS anchors and geofence radius thresholds.'
            }
            action={
              <Button variant="primary" size="md" onClick={handleOpenAdd}>
                <Plus size={16} aria-hidden="true" />
                <span>{isArabic ? 'إضافة فرع جديد' : 'Add New Branch'}</span>
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
          {branches.map((b) => (
            <Card
              key={b.id}
              className="p-5 sm:p-6 flex flex-col justify-between hover:border-brand-600/40 dark:hover:border-brand-400/40 transition-colors"
            >
              <div>
                <div className="flex items-start justify-between mb-4 gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-brand-navy/10 text-brand-navy dark:bg-sky-400/15 dark:text-sky-300 flex items-center justify-center shrink-0">
                      <Building2 size={20} aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <h2 className="font-semibold text-sm text-ink-primary truncate">
                        {isArabic ? b.nameAr : b.name}
                      </h2>
                      <span className="text-[11px] font-semibold text-brand-600 dark:text-brand-400 tracking-wide block truncate">
                        {b.code} • {b.city}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="space-y-2 mb-4">
                  <div className="flex items-center gap-2 text-xs text-ink-secondary">
                    <MapPin size={14} className="text-brand-600 dark:text-brand-400 shrink-0" aria-hidden="true" />
                    <span className="font-mono text-xs tabular-nums truncate">
                      {b.latitude.toFixed(4)}, {b.longitude.toFixed(4)}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 text-xs text-ink-secondary">
                    <Radio size={14} className="text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                    <span>
                      {isArabic ? 'نصف القطر الجغرافي:' : 'Geofence Radius:'}{' '}
                      <strong className="text-ink-primary tabular-nums">
                        {b.geofenceRadiusMeters} {isArabic ? 'متر' : 'meters'}
                      </strong>
                    </span>
                  </div>

                  <div className="flex items-center gap-2 text-xs text-ink-secondary tabular-nums">
                    <Users size={14} className="text-sky-600 dark:text-sky-400 shrink-0" aria-hidden="true" />
                    <span>
                      {b.activeEmployeesCount} {isArabic ? 'موظف مسجل' : 'staff assigned'} •{' '}
                      <strong className="text-emerald-700 dark:text-emerald-400">
                        {b.todayPunchesCount} {isArabic ? 'حاضر اليوم' : 'present'}
                      </strong>
                    </span>
                  </div>
                </div>

                {/* Wi-Fi & Beacons */}
                <div className="pt-3 border-t border-line">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted block mb-1.5">
                    {isArabic ? 'شبكات Wi-Fi المعتمدة' : 'Authorized Corporate SSIDs'}
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {b.wifiBssids.length === 0 ? (
                      <span className="text-xs text-ink-muted italic">
                        {isArabic ? 'إحداثيات GPS فقط' : 'GPS anchor only'}
                      </span>
                    ) : (
                      b.wifiBssids.map((ssid) => (
                        <span
                          key={ssid}
                          className="inline-flex items-center gap-1 text-[11px] font-mono px-2 py-0.5 rounded-md bg-surface-subtle border border-line text-ink-secondary"
                        >
                          <Wifi size={11} aria-hidden="true" />
                          {ssid}
                        </span>
                      ))
                    )}
                  </div>
                </div>
              </div>

              <div className="mt-5 pt-3 border-t border-line flex items-center justify-between gap-2">
                <Badge tone="success" className="gap-1">
                  <CheckCircle2 size={12} aria-hidden="true" />
                  <span>{isArabic ? 'نطاق نشط' : 'ACTIVE ANCHOR'}</span>
                </Badge>
                <div className="flex items-center gap-1.5">
                  {onDelete && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-rose-700 hover:text-rose-800 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-500/10"
                      aria-label={isArabic ? `حذف ${b.nameAr}` : `Delete ${b.name}`}
                      onClick={() => {
                        setDeleteError(null);
                        setDeletingBranch(b);
                      }}
                    >
                      {isArabic ? 'حذف' : 'Delete'}
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={isArabic ? `ضبط إعدادات ${b.nameAr}` : `Configure ${b.name}`}
                    onClick={() => handleOpenEdit(b)}
                  >
                    {isArabic ? 'ضبط الإعدادات' : 'Configure'}
                  </Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Edit / Add Modal */}
      {isModalOpen && (
        <ModalShell
          open={true}
          onClose={() => !savePending && !deletingBranch && setIsModalOpen(false)}
          maxWidthClass="max-w-md"
          closeLabel={isArabic ? 'إغلاق النموذج' : 'Close modal'}
          title={
            editingBranch
              ? isArabic
                ? 'ضبط النطاق الجغرافي للفرع'
                : 'Configure Office Geofence'
              : isArabic
                ? 'إنشاء فرع مكتبي جديد'
                : 'Create New Office Branch'
          }
          subtitle={
            isArabic
              ? 'حدد إحداثيات GPS ونصف القطر المسموح به للتحقق من بصمات الموظفين.'
              : 'Set hardware GPS anchors and allowable radius for employee punch validation.'
          }
          footer={
            <div className="flex items-center justify-between gap-2">
              {editingBranch && onDelete ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="text-rose-700 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-500/10"
                  disabled={savePending || deletePending}
                  onClick={() => {
                    setDeleteError(null);
                    setDeletingBranch(editingBranch);
                  }}
                >
                  <Trash2 size={14} aria-hidden="true" />
                  <span>{isArabic ? 'حذف الفرع' : 'Delete Branch'}</span>
                </Button>
              ) : (
                <span />
              )}
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="md"
                  disabled={savePending || Boolean(deletingBranch)}
                  onClick={() => setIsModalOpen(false)}
                >
                  {isArabic ? 'إلغاء' : 'Cancel'}
                </Button>
                <Button type="submit" form={formId} variant="primary" size="md" loading={savePending}>
                  {isArabic ? 'حفظ إعدادات الفرع' : 'Save Branch Geofence'}
                </Button>
              </div>
            </div>
          }
        >
          <form id={formId} onSubmit={(event) => void handleSave(event)} className="space-y-4">
            {validationError && (
              <StateNotice tone="error">{validationError}</StateNotice>
            )}

            <FormField
              label={isArabic ? 'اسم الفرع (بالإنجليزية)' : 'Branch Name (English)'}
              htmlFor="branch-name-en"
              required
            >
              <input
                id="branch-name-en"
                type="text"
                required
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                className={inputClassName}
                placeholder="e.g. Riyadh HQ - Digital City"
              />
            </FormField>

            <FormField
              label={isArabic ? 'اسم الفرع (بالعربية)' : 'Branch Name (Arabic)'}
              htmlFor="branch-name-ar"
              required={!editingBranch}
              hint={
                editingBranch
                  ? isArabic
                    ? 'الاسم العربي والرمز والمدينة ثابتة بعد الإنشاء.'
                    : 'Arabic name, code, and city are fixed after branch creation.'
                  : undefined
              }
            >
              <input
                id="branch-name-ar"
                type="text"
                required={!editingBranch}
                disabled={Boolean(editingBranch)}
                value={formNameAr}
                onChange={(e) => setFormNameAr(e.target.value)}
                className={inputClassName}
                placeholder="مثال: المقر الرئيسي - الرياض"
              />
            </FormField>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <FormField
                label={isArabic ? 'رمز الفرع' : 'Branch Code'}
                htmlFor="branch-code"
                required={!editingBranch}
              >
                <input
                  id="branch-code"
                  type="text"
                  required={!editingBranch}
                  disabled={Boolean(editingBranch)}
                  value={formCode}
                  onChange={(e) => setFormCode(e.target.value)}
                  className={cn(inputClassName, 'tabular-nums')}
                />
              </FormField>

              <FormField
                label={isArabic ? 'المدينة' : 'City'}
                htmlFor="branch-city"
                required={!editingBranch}
              >
                <input
                  id="branch-city"
                  type="text"
                  required={!editingBranch}
                  disabled={Boolean(editingBranch)}
                  value={formCity}
                  onChange={(e) => setFormCity(e.target.value)}
                  className={inputClassName}
                />
              </FormField>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <FormField
                label={isArabic ? 'خط العرض (Latitude)' : 'Latitude'}
                htmlFor="branch-lat"
                required
              >
                <input
                  id="branch-lat"
                  type="number"
                  step="any"
                  required
                  value={formLat}
                  onChange={(e) => setFormLat(e.target.value)}
                  className={cn(inputClassName, 'font-mono tabular-nums')}
                />
              </FormField>

              <FormField
                label={isArabic ? 'خط الطول (Longitude)' : 'Longitude'}
                htmlFor="branch-lng"
                required
              >
                <input
                  id="branch-lng"
                  type="number"
                  step="any"
                  required
                  value={formLng}
                  onChange={(e) => setFormLng(e.target.value)}
                  className={cn(inputClassName, 'font-mono tabular-nums')}
                />
              </FormField>
            </div>

            <FormField
              label={
                isArabic
                  ? `نصف قطر النطاق الجغرافي (10 – 10,000 متر)`
                  : 'Geofence Radius Threshold (10 – 10,000m)'
              }
              htmlFor="branch-radius"
              hint={isArabic ? 'الافتراضي الموصى به: 150 متر' : 'Recommended default: 150m'}
            >
              <div className="space-y-2.5">
                <div className="flex items-center gap-3">
                  <input
                    id="branch-radius"
                    type="range"
                    min={10}
                    max={10000}
                    step={10}
                    value={safeSliderRadius}
                    onChange={(e) => setFormRadius(parseInt(e.target.value, 10))}
                    className="flex-1 accent-brand-600 dark:accent-brand-400 cursor-pointer"
                  />
                  <input
                    id="branch-radius-number"
                    type="number"
                    min={10}
                    max={10000}
                    aria-label={isArabic ? 'قيمة نصف القطر بالمتر' : 'Geofence radius in meters'}
                    value={Number.isNaN(formRadius) ? '' : formRadius}
                    onChange={(e) => {
                      const val = e.target.value === '' ? NaN : parseInt(e.target.value, 10);
                      setFormRadius(val);
                    }}
                    className={cn(inputClassName, 'w-24 font-mono tabular-nums text-center')}
                  />
                </div>
              </div>
            </FormField>
          </form>
        </ModalShell>
      )}

      {/* Delete Confirmation Modal */}
      {deletingBranch && (
        <ModalShell
          open={true}
          onClose={() => !deletePending && setDeletingBranch(null)}
          maxWidthClass="max-w-md"
          closeLabel={isArabic ? 'إغلاق تأكيد الحذف' : 'Close delete confirmation'}
          title={
            <span className="flex items-center gap-2">
              <AlertTriangle size={18} className="text-rose-600 dark:text-rose-400" aria-hidden="true" />
              <span>{isArabic ? 'تأكيد حذف الفرع' : 'Delete Office Branch?'}</span>
            </span>
          }
          subtitle={
            isArabic
              ? `هل أنت متأكد من حذف فرع "${deletingBranch.nameAr}" (${deletingBranch.code})؟`
              : `Are you sure you want to delete "${deletingBranch.name}" (${deletingBranch.code})?`
          }
          footer={
            <div className="flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="md"
                disabled={deletePending}
                onClick={() => setDeletingBranch(null)}
              >
                {isArabic ? 'إلغاء' : 'Cancel'}
              </Button>
              <Button
                type="button"
                variant="danger"
                size="md"
                loading={deletePending}
                onClick={() => void handleConfirmDelete()}
              >
                <Trash2 size={14} aria-hidden="true" />
                <span>
                  {deletePending
                    ? isArabic
                      ? 'جارٍ الحذف...'
                      : 'Deleting...'
                    : isArabic
                      ? 'تأكيد الحذف'
                      : 'Delete Branch'}
                </span>
              </Button>
            </div>
          }
        >
          <div className="space-y-3">
            {deletingBranch.activeEmployeesCount > 0 && (
              <StateNotice tone="warning">
                <span className="tabular-nums">
                  {isArabic
                    ? `تنبيه: يوجد ${deletingBranch.activeEmployeesCount} موظف مسجل في هذا الفرع. عند الحذف سيتم إلغاء ربطهم بالفرع تلقائياً.`
                    : `Note: ${deletingBranch.activeEmployeesCount} employee(s) are currently assigned to this branch and will be set to Unassigned.`}
                </span>
              </StateNotice>
            )}

            {deleteError && (
              <StateNotice tone="error">{deleteError}</StateNotice>
            )}
          </div>
        </ModalShell>
      )}
    </div>
  );
};
