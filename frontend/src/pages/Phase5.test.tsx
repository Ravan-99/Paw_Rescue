import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthContextValue } from '../context/auth-context';
import * as realtimeHook from '../hooks/useRealtimeReports';
import i18n from '../i18n';
import bnTranslations from '../i18n/bn.json';
import enTranslations from '../i18n/en.json';
import * as api from '../lib/api';
import { MapPage } from './MapPage';
import { ReportPage } from './ReportPage';
import { VolunteerDashboardPage } from './VolunteerDashboardPage';

function collectKeys(obj: Record<string, unknown>, prefix = ''): string[] {
  return Object.entries(obj).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      return collectKeys(value as Record<string, unknown>, path);
    }
    return [path];
  });
}

function makeAuthContext(
  overrides: Partial<AuthContextValue> = {},
): AuthContextValue {
  return {
    user: null,
    session: null,
    role: 'public_user',
    loading: false,
    isConfigured: true,
    isVolunteerOrAbove: false,
    isPasswordRecovery: false,
    signIn: async () => ({ error: null }),
    signUp: async () => ({ error: null }),
    signOut: async () => ({ error: null }),
    resetPasswordForEmail: async () => ({ error: null }),
    updatePassword: async () => ({ error: null }),
    ...overrides,
  };
}

function renderWithAuth(
  ui: React.ReactElement,
  authOverrides: Partial<AuthContextValue> = {},
) {
  return render(
    <MemoryRouter>
      <AuthContext.Provider value={makeAuthContext(authOverrides)}>
        {ui}
      </AuthContext.Provider>
    </MemoryRouter>,
  );
}

describe('Phase 5 i18n key parity', () => {
  it('maintains 100% key parity between en.json and bn.json', () => {
    const enKeys = collectKeys(enTranslations).sort();
    const bnKeys = collectKeys(bnTranslations).sort();
    expect(bnKeys).toEqual(enKeys);
  });
});

describe('VolunteerDashboardPage Phase 5 controls', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('progresses accepted report status to In Progress and Rescued', async () => {
    vi.spyOn(api, 'fetchNearbyReports').mockResolvedValue({
      items: [
        {
          id: 'rep-201',
          condition: 'injured',
          species: 'dog',
          description: 'Injured stray near park',
          coarse_location: { lat: 23.81, lng: 90.41 },
          exact_location: { lat: 23.81045, lng: 90.41255 },
          address_label: 'Gulshan 2',
          status: 'Accepted',
          is_ai_suggestion: true,
          ai_confidence: 0.88,
          priority_score: 0.92,
          distance_km: 0.8,
          created_at: '2026-12-05T12:00:00Z',
        },
      ],
    });
    const statusSpy = vi.spyOn(api, 'updateReportStatus').mockResolvedValue({
      status: 'In Progress',
    });

    renderWithAuth(<VolunteerDashboardPage />, {
      role: 'volunteer',
      isVolunteerOrAbove: true,
      session: { access_token: 'vol-jwt' } as AuthContextValue['session'],
      user: { id: 'vol-1' } as AuthContextValue['user'],
    });

    expect(await screen.findByText(/injured stray near park/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/status note/i), {
      target: { value: 'On the way with carrier' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'In Progress' }));

    await waitFor(() => {
      expect(statusSpy).toHaveBeenCalledWith(
        'vol-jwt',
        'rep-201',
        'In Progress',
        'On the way with carrier',
      );
    });

    expect(
      await screen.findByText(/status updated to In Progress \(Report ID: rep-201\)/i),
    ).toBeInTheDocument();

    statusSpy.mockResolvedValueOnce({ status: 'Rescued' });
    fireEvent.click(screen.getByRole('button', { name: 'Rescued' }));

    await waitFor(() => {
      expect(statusSpy).toHaveBeenCalledWith(
        'vol-jwt',
        'rep-201',
        'Rescued',
        'On the way with carrier',
      );
    });

    expect(
      await screen.findByText(/status updated to Rescued \(Report ID: rep-201\)/i),
    ).toBeInTheDocument();
  });

  it('submits human-in-the-loop AI override feedback for species', async () => {
    vi.spyOn(api, 'fetchNearbyReports').mockResolvedValue({
      items: [
        {
          id: 'rep-202',
          condition: 'sick',
          species: 'dog',
          severity: 0.65,
          description: 'Weak animal near alley',
          coarse_location: { lat: 23.81, lng: 90.41 },
          exact_location: { lat: 23.811, lng: 90.413 },
          status: 'Pending',
          is_ai_suggestion: true,
          ai_confidence: 0.72,
          created_at: '2026-12-05T12:10:00Z',
        },
      ],
    });
    const feedbackSpy = vi.spyOn(api, 'submitAiFeedback').mockResolvedValue({
      message: 'Feedback saved',
    });

    renderWithAuth(<VolunteerDashboardPage />, {
      role: 'volunteer',
      isVolunteerOrAbove: true,
      session: { access_token: 'vol-jwt' } as AuthContextValue['session'],
      user: { id: 'vol-1' } as AuthContextValue['user'],
    });

    expect(await screen.findByText(/weak animal near alley/i)).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: /override \/ confirm ai/i }),
    );

    const humanInput = screen.getByLabelText(/human value/i);
    fireEvent.change(humanInput, { target: { value: 'cat' } });
    fireEvent.click(
      screen.getByRole('button', { name: /save human override/i }),
    );

    await waitFor(() => {
      expect(feedbackSpy).toHaveBeenCalledWith('vol-jwt', 'rep-202', {
        field: 'species',
        ai_value: 'dog',
        human_value: 'cat',
      });
    });

    expect(
      await screen.findByText(/human feedback saved for species \(Report ID: rep-202\)/i),
    ).toBeInTheDocument();
  });

  it('merges and unmerges duplicate candidates', async () => {
    vi.spyOn(api, 'fetchNearbyReports').mockResolvedValue({
      items: [
        {
          id: 'rep-203',
          condition: 'injured',
          species: 'dog',
          description: 'Duplicate candidate case',
          coarse_location: { lat: 23.81, lng: 90.41 },
          exact_location: { lat: 23.812, lng: 90.414 },
          status: 'Pending',
          duplicate_candidates: [
            { report_id: 'rep-100', similarity: 0.94, distance_m: 35 },
            { report_id: 'rep-101', similarity: 0.88, distance_m: 60 },
          ],
          created_at: '2026-12-05T12:20:00Z',
        },
      ],
    });
    const dupSpy = vi.spyOn(api, 'confirmDuplicate').mockResolvedValue({
      status: 'Duplicate',
    });

    renderWithAuth(<VolunteerDashboardPage />, {
      role: 'volunteer',
      isVolunteerOrAbove: true,
      session: { access_token: 'vol-jwt' } as AuthContextValue['session'],
      user: { id: 'vol-1' } as AuthContextValue['user'],
    });

    expect(await screen.findByText(/duplicate candidate case/i)).toBeInTheDocument();

    const unmergeButtons = screen.getAllByRole('button', { name: 'Unmerge' });
    fireEvent.click(unmergeButtons[1]);

    await waitFor(() => {
      expect(dupSpy).toHaveBeenCalledWith(
        'vol-jwt',
        'rep-203',
        'rep-101',
        'unmerge',
      );
    });

    expect(
      await screen.findByText(/unmerged duplicate link with rep-101/i),
    ).toBeInTheDocument();

    const mergeButtons = screen.getAllByRole('button', { name: 'Merge' });
    fireEvent.click(mergeButtons[0]);

    await waitFor(() => {
      expect(dupSpy).toHaveBeenCalledWith(
        'vol-jwt',
        'rep-203',
        'rep-100',
        'merge',
      );
    });

    expect(
      await screen.findByText(/merged report rep-203 as duplicate of rep-100/i),
    ).toBeInTheDocument();
  });
});

describe('Realtime integration on MapPage and ReportPage', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      value: true,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('auto-refreshes MapPage when a realtime report change event arrives', async () => {
    let capturedCallback:
      | ((payload: { new: Record<string, unknown> }) => void)
      | undefined;

    vi.spyOn(realtimeHook, 'useRealtimeReports').mockImplementation((opts) => {
      capturedCallback = opts?.onReportChange as typeof capturedCallback;
      return {
        isLive: true,
        isConfigured: true,
        lastEventAt: null,
      };
    });

    const fetchSpy = vi.spyOn(api, 'fetchPublicReports').mockResolvedValue({
      items: [],
      page: 1,
      per_page: 50,
      total: 0,
    });

    renderWithAuth(<MapPage />);

    expect(screen.getByText(/live updates active/i)).toBeInTheDocument();
    await waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));

    act(() => {
      capturedCallback?.({ new: { id: 'rep-live-1', status: 'Accepted' } });
    });

    await waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(2));
  });

  it('updates latest submitted report status on ReportPage via realtime hook', async () => {
    let capturedCallback:
      | ((payload: { new: Record<string, unknown> }) => void)
      | undefined;

    vi.spyOn(realtimeHook, 'useRealtimeReports').mockImplementation((opts) => {
      capturedCallback = opts?.onReportChange as typeof capturedCallback;
      return {
        isLive: Boolean(opts?.enabled),
        isConfigured: true,
        lastEventAt: null,
      };
    });

    vi.spyOn(api, 'createReport').mockResolvedValue({
      report: {
        id: 'rep-live-99',
        condition: 'injured',
        coarse_location: { lat: 23.81, lng: 90.41 },
        status: 'Pending',
        created_at: '2026-12-05T13:00:00Z',
      },
      ai_triage: {
        is_ai_suggestion: true,
        model_status: 'ok',
        species: 'dog',
        condition: 'injured',
        severity: 0.7,
        condition_confidence: 0.85,
      },
    });

    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: (success: PositionCallback) => {
          success({
            coords: {
              latitude: 23.8103,
              longitude: 90.4125,
              accuracy: 10,
              altitude: null,
              altitudeAccuracy: null,
              heading: null,
              speed: null,
              toJSON: () => ({}),
            },
            timestamp: Date.now(),
            toJSON: () => ({}),
          } as GeolocationPosition);
        },
      },
    });

    renderWithAuth(<ReportPage />);

    fireEvent.click(screen.getByRole('button', { name: /use my gps/i }));
    fireEvent.click(screen.getByRole('button', { name: /04 review & ai brief/i }));
    fireEvent.click(
      await screen.findByRole('button', { name: /submit rescue report/i }),
    );

    expect(await screen.findByTestId('latest-report-status')).toHaveTextContent(
      'Current Status: Pending',
    );

    act(() => {
      capturedCallback?.({ new: { id: 'rep-live-99', status: 'Rescued' } });
    });

    await waitFor(() => {
      expect(screen.getByTestId('latest-report-status')).toHaveTextContent(
        'Current Status: Rescued',
      );
    });
  });
});
