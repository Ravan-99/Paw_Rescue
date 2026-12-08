import { describe, expect, it } from 'vitest';
import type { User } from '@supabase/supabase-js';
import {
  getMobileBottomNavItems,
  getRoleNavItems,
  resolveNavRole,
} from './navigation';

function makeUser(userMetadata: Record<string, unknown> = {}): User {
  return {
    id: 'user-1',
    aud: 'authenticated',
    role: 'authenticated',
    email: 'test@pawrescue.org',
    app_metadata: {},
    user_metadata: userMetadata,
    created_at: '2026-01-01T00:00:00Z',
  } as User;
}

describe('Role-based navigation config', () => {
  it('resolves all 5 navigation roles accurately', () => {
    expect(resolveNavRole(null, 'public_user')).toBe('logged_out');
    expect(resolveNavRole(makeUser(), 'public_user')).toBe('citizen');
    expect(resolveNavRole(makeUser(), 'volunteer')).toBe('volunteer');
    expect(resolveNavRole(makeUser(), 'organization')).toBe('volunteer');
    expect(
      resolveNavRole(makeUser({ role: 'volunteer', pending_verification: true }), 'public_user'),
    ).toBe('unverified_volunteer');
    expect(resolveNavRole(makeUser(), 'admin')).toBe('admin');
  });

  it('returns distinct link sets for each role without duplicating Report CTA', () => {
    const loggedOut = getRoleNavItems('logged_out');
    expect(loggedOut.map((i) => i.id)).toEqual([
      'live-map',
      'how-it-works',
      'volunteer-signup',
    ]);

    const citizen = getRoleNavItems('citizen');
    expect(citizen.map((i) => i.id)).toEqual(['home', 'live-map', 'my-reports']);

    const volunteer = getRoleNavItems('volunteer');
    expect(volunteer.map((i) => i.id)).toEqual(['cases', 'live-map', 'my-cases']);

    const unverified = getRoleNavItems('unverified_volunteer');
    expect(unverified.find((i) => i.id === 'my-cases')?.disabled).toBe(true);

    const admin = getRoleNavItems('admin');
    expect(admin.map((i) => i.id)).toEqual(['verification', 'cases', 'stats']);
  });

  it('returns mobile bottom tab items with prominent Report tab for logged-out and citizen', () => {
    const loggedOutMobile = getMobileBottomNavItems('logged_out');
    expect(loggedOutMobile.find((i) => i.id === 'report')?.prominent).toBe(true);

    const citizenMobile = getMobileBottomNavItems('citizen');
    expect(citizenMobile.find((i) => i.id === 'report')?.prominent).toBe(true);
    expect(citizenMobile.length).toBeLessThanOrEqual(4);

    const volunteerMobile = getMobileBottomNavItems('volunteer');
    expect(volunteerMobile.map((i) => i.id)).toEqual([
      'cases',
      'live-map',
      'my-cases',
    ]);
  });
});
