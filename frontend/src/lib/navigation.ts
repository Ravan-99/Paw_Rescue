import type { User } from '@supabase/supabase-js';
import type { UserRole } from '../context/auth-context';

export const WELCOME_SEEN_STORAGE_KEY = 'pawrescue_seen_welcome';

export type NavRole =
  | 'logged_out'
  | 'citizen'
  | 'volunteer'
  | 'unverified_volunteer'
  | 'admin';

export type NavIconKey =
  | 'home'
  | 'report'
  | 'map'
  | 'my_reports'
  | 'cases'
  | 'my_cases'
  | 'volunteer'
  | 'how_it_works'
  | 'admin_verify'
  | 'admin_stats';

export interface RoleNavConfigItem {
  id: string;
  to: string;
  labelKey: string;
  icon: NavIconKey;
  disabled?: boolean;
  disabledReasonKey?: string;
  prominent?: boolean;
  isAnchor?: boolean;
}

export function hasSeenWelcome(): boolean {
  try {
    return window.localStorage.getItem(WELCOME_SEEN_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function markWelcomeSeen(): void {
  try {
    window.localStorage.setItem(WELCOME_SEEN_STORAGE_KEY, '1');
  } catch {
    // Ignore storage errors in restricted environments
  }
}

export function isPendingVolunteerUser(
  user: User | null,
  role: UserRole,
): boolean {
  if (!user) return false;
  if (role === 'volunteer' || role === 'organization' || role === 'admin') {
    return false;
  }
  const requestedRole = user.user_metadata?.role;
  const pendingFlag = user.user_metadata?.pending_verification;
  return (
    requestedRole === 'volunteer' ||
    requestedRole === 'organization' ||
    pendingFlag === true
  );
}

export function resolveNavRole(
  user: User | null,
  role: UserRole,
): NavRole {
  if (!user) return 'logged_out';
  if (role === 'admin') return 'admin';
  if (role === 'volunteer' || role === 'organization') return 'volunteer';
  if (isPendingVolunteerUser(user, role)) return 'unverified_volunteer';
  return 'citizen';
}

export function getRoleHomePath(role: UserRole, user?: User | null): string {
  if (role === 'admin') return '/admin';
  if (role === 'volunteer' || role === 'organization') return '/volunteer';
  if (isPendingVolunteerUser(user ?? null, role)) return '/volunteer/pending';
  return '/home';
}

/**
 * Single source of truth for desktop center navigation links (max 4).
 * The primary yellow "Report an animal" CTA lives in the right utilities group
 * for logged_out and citizen roles so it is never duplicated.
 */
export function getRoleNavItems(navRole: NavRole): RoleNavConfigItem[] {
  switch (navRole) {
    case 'logged_out':
      return [
        { id: 'live-map', to: '/map', labelKey: 'nav.liveMap', icon: 'map' },
        {
          id: 'how-it-works',
          to: '/home#how-it-works',
          labelKey: 'nav.howItWorks',
          icon: 'how_it_works',
          isAnchor: true,
        },
        {
          id: 'volunteer-signup',
          to: '/auth?mode=signup&role=volunteer',
          labelKey: 'nav.volunteerShort',
          icon: 'volunteer',
        },
      ];
    case 'citizen':
      return [
        { id: 'home', to: '/home', labelKey: 'nav.home', icon: 'home' },
        { id: 'live-map', to: '/map', labelKey: 'nav.liveMap', icon: 'map' },
        {
          id: 'my-reports',
          to: '/my-reports',
          labelKey: 'nav.myReports',
          icon: 'my_reports',
        },
      ];
    case 'volunteer':
      return [
        { id: 'cases', to: '/volunteer', labelKey: 'nav.cases', icon: 'cases' },
        { id: 'live-map', to: '/map', labelKey: 'nav.liveMap', icon: 'map' },
        {
          id: 'my-cases',
          to: '/my-cases',
          labelKey: 'nav.myCases',
          icon: 'my_cases',
        },
      ];
    case 'unverified_volunteer':
      return [
        {
          id: 'cases',
          to: '/volunteer/pending',
          labelKey: 'nav.cases',
          icon: 'cases',
        },
        { id: 'live-map', to: '/map', labelKey: 'nav.liveMap', icon: 'map' },
        {
          id: 'my-cases',
          to: '/my-cases',
          labelKey: 'nav.myCases',
          icon: 'my_cases',
          disabled: true,
          disabledReasonKey: 'nav.awaitingVerificationTooltip',
        },
      ];
    case 'admin':
      return [
        {
          id: 'verification',
          to: '/admin',
          labelKey: 'nav.verification',
          icon: 'admin_verify',
        },
        { id: 'cases', to: '/map', labelKey: 'nav.cases', icon: 'cases' },
        {
          id: 'stats',
          to: '/admin#stats',
          labelKey: 'nav.stats',
          icon: 'admin_stats',
          isAnchor: true,
        },
      ];
  }
}

/**
 * Single source of truth for mobile floating bottom tab bar (3-4 tabs).
 * Includes the prominent Report tab for logged_out & citizen roles.
 */
export function getMobileBottomNavItems(navRole: NavRole): RoleNavConfigItem[] {
  switch (navRole) {
    case 'logged_out':
      return [
        { id: 'home', to: '/home', labelKey: 'nav.home', icon: 'home' },
        {
          id: 'report',
          to: '/report',
          labelKey: 'nav.reportAnimal',
          icon: 'report',
          prominent: true,
        },
        { id: 'live-map', to: '/map', labelKey: 'nav.liveMap', icon: 'map' },
        {
          id: 'volunteer-signup',
          to: '/auth?mode=signup&role=volunteer',
          labelKey: 'nav.volunteerShort',
          icon: 'volunteer',
        },
      ];
    case 'citizen':
      return [
        { id: 'home', to: '/home', labelKey: 'nav.home', icon: 'home' },
        {
          id: 'report',
          to: '/report',
          labelKey: 'nav.reportAnimal',
          icon: 'report',
          prominent: true,
        },
        { id: 'live-map', to: '/map', labelKey: 'nav.liveMap', icon: 'map' },
        {
          id: 'my-reports',
          to: '/my-reports',
          labelKey: 'nav.myReports',
          icon: 'my_reports',
        },
      ];
    case 'volunteer':
    case 'unverified_volunteer':
    case 'admin':
      return getRoleNavItems(navRole);
  }
}
