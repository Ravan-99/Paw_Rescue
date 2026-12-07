import type { User } from '@supabase/supabase-js';
import type { UserRole } from '../context/auth-context';

export const WELCOME_SEEN_STORAGE_KEY = 'pawrescue_seen_welcome';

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

export function getRoleHomePath(role: UserRole, user?: User | null): string {
  if (role === 'admin') return '/admin';
  if (role === 'volunteer' || role === 'organization') return '/volunteer';
  if (isPendingVolunteerUser(user ?? null, role)) return '/volunteer/pending';
  return '/home';
}
