/**
 * Official Shiftly® Brand Identity Vector Specs
 * Synchronized with web-admin/src/components/ShiftlyLogo.tsx:
 * - Kinetic Ribbons "S" Mark on Deep Brand Navy (#0B1F24) squircle badge
 * - Upper Kinetic Shift Ribbon in Electric Mint (#10D98E) + highlight (#47F0AF)
 * - Lower Kinetic Shift Ribbon in Glacier Teal (#2DD4BF) + highlight (#7CEEE0)
 */

import { MACQUIRES_PALETTE, SHIFTLY_PALETTE } from '../theme/colors';

export interface MacqLogoSpec {
  conceptId: 'CONCEPT_A_PEOPLE_M_CROWN';
  viewBox: string;
  mPillarsPath: string;
  baseVerificationBarPath: string;
  humanApexCircle: {
    cx: number;
    cy: number;
    r: number;
    fill: string;
  };
  colors: {
    badgeBackground: string;
    badgeBorder: string;
    mStroke: string;
    accentOrange: string;
  };
}

export function getMacqLogoSpec(isDark: boolean = false): MacqLogoSpec {
  return {
    conceptId: 'CONCEPT_A_PEOPLE_M_CROWN',
    viewBox: '0 0 48 48',
    mPillarsPath:
      'M9 36V16C9 14.3431 10.3431 13 12 13C13.1 13 14.1 13.6 14.6 14.5L24 30L33.4 14.5C33.9 13.6 34.9 13 36 13C37.6569 13 39 14.3431 39 16V36',
    baseVerificationBarPath: 'M16 39H32',
    humanApexCircle: {
      cx: 24,
      cy: 12.5,
      r: 4.8,
      fill: SHIFTLY_PALETTE.brandTeal,
    },
    colors: {
      badgeBackground: isDark
        ? SHIFTLY_PALETTE.brandNavy
        : SHIFTLY_PALETTE.brand600,
      badgeBorder: SHIFTLY_PALETTE.brand700,
      mStroke: MACQUIRES_PALETTE.white,
      accentOrange: SHIFTLY_PALETTE.brandTeal,
    },
  };
}

/**
 * Official Shiftly® Kinetic Ribbons "S" Mark Vector Spec
 * Exact match to web-admin/src/components/ShiftlyLogo.tsx
 */
export interface ShiftlyLogoSpec {
  conceptId: 'CONCEPT_KINETIC_RIBBONS';
  viewBox: string;
  upperRibbonPath: string;
  upperHighlightPath: string;
  lowerRibbonPath: string;
  lowerHighlightPath: string;
  colors: {
    badgeBackground: string;
    badgeBorder: string;
    upperRibbon: string;
    upperHighlight: string;
    lowerRibbon: string;
    lowerHighlight: string;
  };
}

export function getShiftlyLogoSpec(isDark: boolean = false): ShiftlyLogoSpec {
  return {
    conceptId: 'CONCEPT_KINETIC_RIBBONS',
    viewBox: '0 0 64 64',
    upperRibbonPath:
      'M27.5 11H49.5C51.6 11 52.6 13.5 51.1 15L29.6 35.6C27.7 37.4 24.7 37.3 22.9 35.4L15.4 27.6C13.3 25.4 13.5 22 15.8 20L24.2 12.6C25.1 11.6 26.3 11 27.5 11Z',
    upperHighlightPath:
      'M35.5 11H49.5C51.6 11 52.6 13.5 51.1 15L29.6 35.6C28.8 36.4 27.7 36.8 26.7 36.9L38.2 25.8C40.1 24 40.2 21 38.4 19.1L31.8 12.2C32.9 11.4 34.2 11 35.5 11Z',
    lowerRibbonPath:
      'M36.5 53H14.5C12.4 53 11.4 50.5 12.9 49L34.4 28.4C36.3 26.6 39.3 26.7 41.1 28.6L48.6 36.4C50.7 38.6 50.5 42 48.2 44L39.8 51.4C38.9 52.4 37.7 53 36.5 53Z',
    lowerHighlightPath:
      'M28.5 53H14.5C12.4 53 11.4 50.5 12.9 49L34.4 28.4C35.2 27.6 36.3 27.2 37.3 27.1L25.8 38.2C23.9 40 23.8 43 25.6 44.9L32.2 51.8C31.1 52.6 29.8 53 28.5 53Z',
    colors: {
      badgeBackground: SHIFTLY_PALETTE.brandNavy,
      badgeBorder: isDark
        ? 'rgba(255, 255, 255, 0.12)'
        : 'rgba(255, 255, 255, 0.10)',
      upperRibbon: SHIFTLY_PALETTE.brandTeal, // #10D98E
      upperHighlight: '#47F0AF',
      lowerRibbon: SHIFTLY_PALETTE.brand400,  // #2DD4BF
      lowerHighlight: '#7CEEE0',
    },
  };
}
