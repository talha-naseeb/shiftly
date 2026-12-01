export interface BranchDraft {
  name: string;
  nameAr: string;
  code: string;
  city: string;
  latitude: string;
  longitude: string;
  radiusMeters: number;
}

export function validateBranchDraft(draft: BranchDraft): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!draft.name.trim()) errors.name = 'Branch name (English) is required.';
  if (!draft.nameAr.trim()) errors.nameAr = 'Branch name (Arabic) is required.';
  if (!draft.code.trim()) errors.code = 'Branch code is required.';
  if (!draft.city.trim()) errors.city = 'City is required.';

  const latitude = Number.parseFloat(draft.latitude);
  if (Number.isNaN(latitude) || latitude < -90 || latitude > 90) {
    errors.latitude = 'Invalid latitude. Must be between -90 and 90 degrees.';
  }

  const longitude = Number.parseFloat(draft.longitude);
  if (Number.isNaN(longitude) || longitude < -180 || longitude > 180) {
    errors.longitude = 'Invalid longitude. Must be between -180 and 180 degrees.';
  }

  if (
    !Number.isFinite(draft.radiusMeters) ||
    draft.radiusMeters < 10 ||
    draft.radiusMeters > 10000
  ) {
    errors.radius = 'Geofence radius must be between 10 and 10,000 meters.';
  }

  return errors;
}

export const ARABIC_BRANCH_MESSAGES: Record<string, string> = {
  name: 'اسم الفرع بالإنجليزية مطلوب.',
  nameAr: 'اسم الفرع بالعربية مطلوب.',
  code: 'رمز الفرع مطلوب.',
  city: 'المدينة مطلوبة.',
  latitude: 'خط العرض غير صحيح. يجب أن يكون بين -90 و 90 درجة.',
  longitude: 'خط الطول غير صحيح. يجب أن يكون بين -180 و 180 درجة.',
  radius: 'نطاق السياج الجغرافي يجب أن يكون بين 10 و 10,000 متر.',
};

export function firstBranchError(
  errors: Record<string, string>,
  isArabic: boolean,
): string | null {
  const key = Object.keys(errors)[0];
  if (!key) return null;
  return isArabic ? ARABIC_BRANCH_MESSAGES[key] ?? errors[key] : errors[key];
}
