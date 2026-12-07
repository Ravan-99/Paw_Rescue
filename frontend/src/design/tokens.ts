/**
 * PawRescue Design System Tokens (v2.0)
 * Unified yellow/black visual language inspired by the Triply mobile reference
 * and the PawRescue design boards.
 */

export const colors = {
  brand: {
    yellow: '#FFD60A',
    yellowHover: '#EAC300',
    yellowSoft: '#FFF7CC',
    ink: '#0F0F0F',
    inkElevated: '#1C1C1C',
  },
  neutral: {
    white: '#FFFFFF',
    tile: '#F4F4F4',
    tileDark: '#262626',
    border: '#E5E5E5',
    borderDark: '#2E2E2E',
    textPrimary: '#0F0F0F',
    textSecondary: '#5C5C5C',
    textPrimaryDark: '#FAFAFA',
    textSecondaryDark: '#A3A3A3',
  },
  severity: {
    critical: '#DC2626',
    criticalSoft: '#FEE2E2',
    criticalDarkSoft: '#450A0A',
    high: '#EA580C',
    highSoft: '#FFEDD5',
    highDarkSoft: '#431407',
    moderate: '#F59E0B',
    moderateSoft: '#FEF3C7',
    moderateDarkSoft: '#451A03',
    low: '#16A34A',
    lowSoft: '#DCFCE7',
    lowDarkSoft: '#052E16',
  },
  status: {
    rescued: '#0F766E',
    rescuedSoft: '#CCFBF1',
    rescuedDarkSoft: '#042F2E',
  },
  canvas: {
    lightGradient:
      'linear-gradient(160deg, #EFE9F7 0%, #FBF6EE 52%, #F2F2F4 100%)',
    darkSurface: '#0F0F0F',
  },
} as const;

export const typography = {
  fontFamily: {
    sans: "'Inter', 'Hind Siliguri', 'Noto Sans Bengali', system-ui, -apple-system, sans-serif",
    bangla: "'Hind Siliguri', 'Noto Sans Bengali', 'Inter', sans-serif",
  },
  heading: {
    weight: 800,
    letterSpacing: '-0.03em',
    mobileSizes: {
      h1: '2.25rem', // 36px
      h2: '1.75rem', // 28px
      h3: '1.25rem', // 20px
    },
    desktopSizes: {
      hero: '4.5rem', // 72px (64-80px range)
      h1: '3.25rem', // 52px
      h2: '2.25rem', // 36px
    },
  },
  ui: {
    weightMedium: 500,
    weightSemibold: 600,
  },
} as const;

export const radii = {
  pill: '999px',
  card: '28px',
  cardLg: '32px',
  phoneFrame: '54px',
  tile: '18px',
} as const;

export const shadows = {
  card: '0 12px 32px rgba(15, 15, 15, 0.08), 0 2px 6px rgba(15, 15, 15, 0.04)',
  cardHover:
    '0 20px 44px rgba(15, 15, 15, 0.12), 0 4px 12px rgba(15, 15, 15, 0.06)',
  floatingNav:
    '0 14px 36px rgba(15, 15, 15, 0.14), 0 2px 8px rgba(15, 15, 15, 0.06)',
  bottomSheet: '0 -12px 40px rgba(15, 15, 15, 0.18)',
} as const;

export type SeverityLevel = 'critical' | 'high' | 'moderate' | 'low';

export const SEVERITY_META: Record<
  SeverityLevel,
  {
    color: string;
    softBg: string;
    darkSoftBg: string;
    textOnSoft: string;
    darkTextOnSoft: string;
  }
> = {
  critical: {
    color: colors.severity.critical,
    softBg: colors.severity.criticalSoft,
    darkSoftBg: colors.severity.criticalDarkSoft,
    textOnSoft: '#991B1B',
    darkTextOnSoft: '#FCA5A5',
  },
  high: {
    color: colors.severity.high,
    softBg: colors.severity.highSoft,
    darkSoftBg: colors.severity.highDarkSoft,
    textOnSoft: '#9A3412',
    darkTextOnSoft: '#FDBA74',
  },
  moderate: {
    color: colors.severity.moderate,
    softBg: colors.severity.moderateSoft,
    darkSoftBg: colors.severity.moderateDarkSoft,
    textOnSoft: '#92400E',
    darkTextOnSoft: '#FCD34D',
  },
  low: {
    color: colors.severity.low,
    softBg: colors.severity.lowSoft,
    darkSoftBg: colors.severity.lowDarkSoft,
    textOnSoft: '#166534',
    darkTextOnSoft: '#86EFAC',
  },
};

export const tokens = {
  colors,
  typography,
  radii,
  shadows,
  severityMeta: SEVERITY_META,
} as const;
