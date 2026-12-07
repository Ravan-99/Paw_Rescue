import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Session, User } from '@supabase/supabase-js';
import { AuthContext, type AuthContextValue, type UserRole } from '../context/auth-context';
import { RequireAuth, RequireRole } from '../components/RouteGuards';
import { AdminDashboardPage } from './AdminDashboardPage';
import { TrackReportPage } from './TrackReportPage';
import { VolunteerDashboardPage } from './VolunteerDashboardPage';
import * as api from '../lib/api';
import i18n from '../i18n';

function makeAuthValue(overrides: Partial<AuthContextValue> = {}): AuthContextValue {
  const role: UserRole = overrides.role ?? 'public_user';
  return {
    user: null,
    session: null,
    role,
    loading: false,
    isConfigured: true,
    isVolunteerOrAbove:
      role === 'volunteer' || role === 'organization' || role === 'admin',
    isPasswordRecovery: false,
    signIn: async () => ({ error: null }),
    signUp: async () => ({ error: null }),
    signOut: async () => ({ error: null }),
    resetPasswordForEmail: async () => ({ error: null }),
    updatePassword: async () => ({ error: null }),
    ...overrides,
  };
}

describe('Route Guards, TrackReportPage, Volunteer On-Duty & Admin Portal', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('RequireAuth redirects unauthenticated user to /auth', () => {
    render(
      <AuthContext.Provider value={makeAuthValue({ user: null })}>
        <MemoryRouter initialEntries={['/my-reports']}>
          <Routes>
            <Route
              path="/my-reports"
              element={
                <RequireAuth>
                  <div>Private Reports</div>
                </RequireAuth>
              }
            />
            <Route path="/auth" element={<div>Auth Screen</div>} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(screen.getByText('Auth Screen')).toBeInTheDocument();
  });

  it('RequireRole shows Awaiting verification screen for unverified volunteer', () => {
    const pendingUser = {
      id: 'vol-pending-1',
      email: 'pending@example.com',
      app_metadata: { role: 'public_user' },
      user_metadata: { role: 'volunteer' },
    } as unknown as User;

    render(
      <AuthContext.Provider
        value={makeAuthValue({ user: pendingUser, role: 'public_user' })}
      >
        <MemoryRouter initialEntries={['/volunteer']}>
          <Routes>
            <Route
              path="/volunteer"
              element={
                <RequireRole roles={['volunteer', 'organization', 'admin']}>
                  <div>Verified Queue</div>
                </RequireRole>
              }
            />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(
      screen.getByRole('heading', { name: /awaiting verification/i }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Verified Queue')).toBeNull();
  });

  it('TrackReportPage renders StatusTimeline and coarse area without exact coordinates', async () => {
    vi.spyOn(api, 'fetchReportById').mockResolvedValueOnce({
      id: 'rep-track-1',
      species: 'Dog',
      condition: 'injured',
      severity: 0.88,
      status: 'Accepted',
      coarse_location: { lat: 23.751, lng: 90.376 },
      address_label: 'Dhanmondi 27',
      condition_summary_en: 'Dog resting near gate, bleeding paw.',
      is_ai_suggestion: true,
      created_at: '2026-12-06T10:00:00Z',
    });

    render(
      <AuthContext.Provider value={makeAuthValue()}>
        <MemoryRouter initialEntries={['/track/rep-track-1']}>
          <Routes>
            <Route path="/track/:id" element={<TrackReportPage />} />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(
      await screen.findByRole('heading', { name: /live rescue tracking/i }),
    ).toBeInTheDocument();
    expect(screen.getByText(/coarse area/i)).toBeInTheDocument();
    expect(screen.getByText(/dhanmondi 27/i)).toBeInTheDocument();
    expect(
      screen.getByText(/dog resting near gate, bleeding paw/i),
    ).toBeInTheDocument();
  });

  it('AdminDashboardPage lists pending volunteers and approves via PATCH verifyVolunteer', async () => {
    const adminUser = { id: 'admin-1', email: 'admin@example.com' } as User;
    const adminSession = { access_token: 'admin-tok' } as Session;

    vi.spyOn(api, 'fetchAdminVolunteers').mockResolvedValueOnce({
      items: [
        {
          id: 'vol-1',
          role: 'volunteer',
          full_name: 'Rafi Ahmed',
          area: 'Dhanmondi',
          proof_note: 'BD Vet Rescue Group',
          is_verified: false,
        },
      ],
    });
    vi.spyOn(api, 'fetchPublicReports').mockResolvedValueOnce({
      items: [
        {
          id: 'rep-1',
          condition: 'injured',
          status: 'Pending',
          coarse_location: { lat: 23.81, lng: 90.41 },
          created_at: '2026-12-06T10:00:00Z',
        },
      ],
      page: 1,
      per_page: 50,
      total: 1,
    });
    const verifySpy = vi.spyOn(api, 'verifyVolunteer').mockResolvedValueOnce({
      profile: {
        id: 'vol-1',
        role: 'volunteer',
        full_name: 'Rafi Ahmed',
        is_verified: true,
      },
    });

    render(
      <AuthContext.Provider
        value={makeAuthValue({
          user: adminUser,
          session: adminSession,
          role: 'admin',
        })}
      >
        <MemoryRouter initialEntries={['/admin']}>
          <Routes>
            <Route
              path="/admin"
              element={
                <RequireRole roles={['admin']}>
                  <AdminDashboardPage />
                </RequireRole>
              }
            />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(await screen.findByText('Rafi Ahmed')).toBeInTheDocument();

    // Clicking Approve opens the Review & Proof modal first
    fireEvent.click(screen.getByRole('button', { name: /approve/i }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('BD Vet Rescue Group')).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: /approve/i }));

    await waitFor(() => {
      expect(verifySpy).toHaveBeenCalledWith('admin-tok', 'vol-1', true);
    });
    expect(screen.getByText(/volunteer status updated/i)).toBeInTheDocument();
    // Approved row must not render a Reject button
    expect(screen.queryByRole('button', { name: /reject/i })).toBeNull();
    expect(screen.getByRole('button', { name: /remove/i })).toBeInTheDocument();
  });

  it('VolunteerDashboardPage renders On-Duty toggle and calls updateVolunteerAvailability', async () => {
    const volUser = { id: 'vol-2', email: 'vol@example.com' } as User;
    const volSession = { access_token: 'vol-tok' } as Session;

    vi.spyOn(api, 'fetchNearbyReports').mockResolvedValueOnce({ items: [] });
    const availSpy = vi
      .spyOn(api, 'updateVolunteerAvailability')
      .mockResolvedValueOnce({});

    render(
      <AuthContext.Provider
        value={makeAuthValue({
          user: volUser,
          session: volSession,
          role: 'volunteer',
        })}
      >
        <MemoryRouter initialEntries={['/volunteer']}>
          <Routes>
            <Route
              path="/volunteer"
              element={<VolunteerDashboardPage />}
            />
          </Routes>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    const onDutyBtn = await screen.findByRole('switch', { name: /on-duty/i });
    expect(onDutyBtn).toHaveAttribute('aria-checked', 'true');

    fireEvent.click(onDutyBtn);

    await waitFor(() => {
      expect(availSpy).toHaveBeenCalledWith(
        'vol-tok',
        expect.objectContaining({ is_on_duty: false }),
      );
    });
  });
});
