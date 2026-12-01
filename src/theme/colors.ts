/**
 * Official Shiftly Design System — Single Source of Truth
 * Mirrors web-admin/src/index.css and web-admin/tailwind.config.js so mobile
 * and web admin share identical light/dark surfaces, inks, borders, and brand teal tokens.
 */
export const SHIFTLY_PALETTE = {
  // Brand Teal / Emerald / Deep Navy scale (matches web-admin tailwind brand.*)
  brand50: '#F0FDFA',
  brand100: '#CCFBF1',
  brand400: '#2DD4BF',
  brand500: '#0D9488',
  brand600: '#0F766E',
  brand700: '#115E59',
  brand800: '#134E4A',
  brandNavy: '#0B1F24',
  brandNavyDark: '#071418',
  brandTeal: '#10D98E',
  brandCoral: '#E11D48',

  // Light Surfaces & Inks (matches web-admin :root RGB tokens)
  surfaceCanvasLight: '#F8FAFC', // rgb(248 250 252)
  surfaceCardLight: '#FFFFFF',   // rgb(255 255 255)
  surfaceSubtleLight: '#F1F5F9', // rgb(241 245 249)
  borderLight: '#E2E8F0',        // rgb(226 232 240)
  inkPrimaryLight: '#0F172A',    // rgb(15 23 42)
  inkSecondaryLight: '#475569',  // rgb(71 85 105)
  inkMutedLight: '#64748B',      // rgb(100 116 139)

  // Dark Surfaces & Inks (matches web-admin .dark RGB tokens)
  surfaceCanvasDark: '#090D10',  // rgb(9 13 16)
  surfaceCardDark: '#11161B',    // rgb(17 22 27)
  surfaceSubtleDark: '#182026',  // rgb(24 32 38)
  borderDark: '#1F2933',         // rgb(31 41 51)
  inkPrimaryDark: '#F8FAFC',     // rgb(248 250 252)
  inkSecondaryDark: '#CBD5E1',   // rgb(203 213 225)
  inkMutedDark: '#94A3B8',       // rgb(148 163 184)

  // Pure Neutrals
  white: '#FFFFFF',
  black: '#000000',
} as const;

/**
 * Legacy compatibility alias mapped to the unified Shiftly Web-Admin palette
 * (mirrors web-admin tailwind.config.js `macq.*` aliases).
 */
export const MACQUIRES_PALETTE = {
  oxfordBlue: SHIFTLY_PALETTE.brandNavy,        // #0B1F24
  prussianBlue: SHIFTLY_PALETTE.brand600,       // #0F766E
  indigoDye: SHIFTLY_PALETTE.brand700,          // #115E59
  bdazzledBlue: '#1E293B',                      // Slate 800
  davysGrey: SHIFTLY_PALETTE.inkSecondaryLight, // #475569
  spanishGrey: SHIFTLY_PALETTE.inkMutedLight,   // #64748B
  orangePantone: SHIFTLY_PALETTE.brand500,      // #0D9488
  white: SHIFTLY_PALETTE.white,
  black: SHIFTLY_PALETTE.black,
} as const;

export interface ThemeColors {
  isDark: boolean;
  background: string;
  surface: string;
  surfaceElevated: string;
  surfaceSubtle: string;
  primary: string;
  primaryBright: string;
  primarySoft: string;
  secondary: string;
  secondarySoft: string;
  tertiary: string;
  tertiarySoft: string;
  accent: string;
  accentSoft: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  textOnPrimary: string;
  border: string;
  successBg: string;
  successText: string;
  warningBg: string;
  warningText: string;
  dangerBg: string;
  dangerText: string;
  rejectButton: string;
  badgeRed: string;
  shadow: string;
}

export const lightColors: ThemeColors = {
  isDark: false,
  background: SHIFTLY_PALETTE.surfaceCanvasLight,     // #F8FAFC
  surface: SHIFTLY_PALETTE.surfaceCardLight,          // #FFFFFF
  surfaceElevated: SHIFTLY_PALETTE.surfaceCardLight,  // #FFFFFF
  surfaceSubtle: SHIFTLY_PALETTE.surfaceSubtleLight,  // #F1F5F9
  primary: SHIFTLY_PALETTE.brand600,                  // #0F766E (brand-600)
  primaryBright: SHIFTLY_PALETTE.brand500,            // #0D9488 (brand-500)
  primarySoft: SHIFTLY_PALETTE.brand50,               // #F0FDFA (brand-50)
  secondary: SHIFTLY_PALETTE.brandNavy,               // #0B1F24 (brand-navy)
  secondarySoft: SHIFTLY_PALETTE.brand100,            // #CCFBF1 (brand-100)
  tertiary: SHIFTLY_PALETTE.brand700,                 // #115E59 (brand-700)
  tertiarySoft: SHIFTLY_PALETTE.brand50,              // #F0FDFA
  accent: SHIFTLY_PALETTE.brand500,                   // #0D9488 (brand-500)
  accentSoft: SHIFTLY_PALETTE.brand100,               // #CCFBF1 (brand-100)
  textPrimary: SHIFTLY_PALETTE.inkPrimaryLight,       // #0F172A
  textSecondary: SHIFTLY_PALETTE.inkSecondaryLight,   // #475569
  textMuted: SHIFTLY_PALETTE.inkMutedLight,           // #64748B
  textOnPrimary: SHIFTLY_PALETTE.white,               // #FFFFFF
  border: SHIFTLY_PALETTE.borderLight,                // #E2E8F0
  successBg: '#ECFDF5',                               // emerald-50
  successText: '#047857',                             // emerald-700
  warningBg: '#FFFBEB',                               // amber-50
  warningText: '#B45309',                             // amber-700
  dangerBg: '#FFF1F2',                                // rose-50
  dangerText: '#BE123C',                              // rose-700
  rejectButton: SHIFTLY_PALETTE.inkSecondaryLight,    // #475569
  badgeRed: SHIFTLY_PALETTE.brandCoral,               // #E11D48
  shadow: SHIFTLY_PALETTE.inkPrimaryLight,            // #0F172A
};

export const darkColors: ThemeColors = {
  isDark: true,
  background: SHIFTLY_PALETTE.surfaceCanvasDark,      // #090D10
  surface: SHIFTLY_PALETTE.surfaceCardDark,           // #11161B
  surfaceElevated: SHIFTLY_PALETTE.surfaceSubtleDark, // #182026
  surfaceSubtle: SHIFTLY_PALETTE.surfaceSubtleDark,   // #182026
  primary: SHIFTLY_PALETTE.brand500,                  // #0D9488 (brand-500)
  primaryBright: SHIFTLY_PALETTE.brand400,            // #2DD4BF (brand-400)
  primarySoft: '#132A2E',                             // brand-500/15 over cardDark
  secondary: SHIFTLY_PALETTE.brandTeal,               // #10D98E (brand-teal)
  secondarySoft: '#0F2922',                           // emerald-500/15 over cardDark
  tertiary: SHIFTLY_PALETTE.brand400,                 // #2DD4BF
  tertiarySoft: '#132A2E',
  accent: SHIFTLY_PALETTE.brand400,                   // #2DD4BF (focus ring / dark accent)
  accentSoft: '#132A2E',
  textPrimary: SHIFTLY_PALETTE.inkPrimaryDark,        // #F8FAFC
  textSecondary: SHIFTLY_PALETTE.inkSecondaryDark,    // #CBD5E1
  textMuted: SHIFTLY_PALETTE.inkMutedDark,            // #94A3B8
  textOnPrimary: SHIFTLY_PALETTE.white,               // #FFFFFF
  border: SHIFTLY_PALETTE.borderDark,                 // #1F2933
  successBg: '#062B22',
  successText: '#34D399',                             // emerald-400
  warningBg: '#2B1F09',
  warningText: '#FBBF24',                             // amber-400
  dangerBg: '#2D0F18',
  dangerText: '#FB7185',                              // rose-400
  rejectButton: '#334155',                            // slate-700
  badgeRed: SHIFTLY_PALETTE.brandCoral,               // #E11D48
  shadow: SHIFTLY_PALETTE.black,                      // #000000
};
