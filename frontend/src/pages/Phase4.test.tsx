import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthContextValue } from '../context/auth-context';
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

function makeAuthContext(overrides: Partial<AuthContextValue> = {}): AuthContextValue {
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

describe('Phase 4 i18n key parity', () => {
  it('maintains 100% key parity between en.json and bn.json', () => {
    const enKeys = collectKeys(enTranslations).sort();
    const bnKeys = collectKeys(bnTranslations).sort();
    expect(bnKeys).toEqual(enKeys);
  });
});

describe('MapPage (Phase 4)', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('displays coarse privacy notice, renders public reports list, and filters by status', async () => {
    const fetchSpy = vi.spyOn(api, 'fetchPublicReports').mockResolvedValue({
      items: [
        {
          id: 'rep-1',
          condition: 'injured',
          species: 'dog',
          description: 'Limping near lake gate',
          coarse_location: { lat: 23.746, lng: 90.376 },
          address_label: 'Dhanmondi Lake',
          status: 'Pending',
          is_ai_suggestion: true,
          created_at: '2026-12-05T10:00:00Z',
        },
      ],
      page: 1,
      per_page: 50,
      total: 1,
    });

    renderWithAuth(<MapPage />);

    expect(
      screen.getByText(/rounded\/jittered \(~300–500 m\)/i),
    ).toBeInTheDocument();

    expect(await screen.findByText(/limping near lake gate/i)).toBeInTheDocument();
    expect(screen.getByText(/23\.746, 90\.376/)).toBeInTheDocument();
    expect(screen.getByText('AI suggestion')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Pending' }));

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith('Pending', 1, 50);
    });
  });
});

describe('ReportPage map picker & reverse geocoding (Phase 4)', () => {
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

  it('renders LeafletMap picker and auto-populates address_label via reverseGeocode on GPS', async () => {
    const reverseSpy = vi.spyOn(api, 'reverseGeocode').mockResolvedValue({
      address_label: 'Dhanmondi 27, Dhaka',
    });

    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: (success: PositionCallback) => {
          success({
            coords: {
              latitude: 23.750123,
              longitude: 90.375456,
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

    expect(screen.getByTestId('leaflet-map')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /use my gps/i }));

    await waitFor(() => {
      expect(reverseSpy).toHaveBeenCalledWith(23.750123, 90.375456);
    });

    await waitFor(() => {
      expect(screen.getByLabelText(/landmark \/ address/i)).toHaveValue(
        'Dhanmondi 27, Dhaka',
      );
    });
  });

  it('gracefully ignores reverseGeocode errors without blocking form', async () => {
    vi.spyOn(api, 'reverseGeocode').mockRejectedValue(
      new Error('Nominatim rate limit'),
    );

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

    await waitFor(() => {
      expect(screen.getByText(/location pinned on map/i)).toBeInTheDocument();
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('VolunteerDashboardPage (Phase 4)', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows registration form for public_user and displays verification pending notice after submit', async () => {
    const registerSpy = vi.spyOn(api, 'registerVolunteer').mockResolvedValue({
      message: 'Registration submitted',
    });

    renderWithAuth(<VolunteerDashboardPage />, {
      role: 'public_user',
      isVolunteerOrAbove: false,
      session: { access_token: 'user-jwt' } as AuthContextValue['session'],
      user: { id: 'user-1' } as AuthContextValue['user'],
    });

    fireEvent.change(screen.getByLabelText(/full name/i), {
      target: { value: 'Amina Rahman' },
    });
    fireEvent.change(screen.getByLabelText(/phone number/i), {
      target: { value: '+8801711000000' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: /submit registration/i }),
    );

    await waitFor(() => {
      expect(registerSpy).toHaveBeenCalledWith('user-jwt', {
        role: 'volunteer',
        full_name: 'Amina Rahman',
        phone: '+8801711000000',
        organization_name: undefined,
        language: 'en',
      });
    });

    expect(
      await screen.findByText(/pending admin verification/i),
    ).toBeInTheDocument();
  });

  it('loads nearby ranked cases for verified volunteer and accepts a rescue', async () => {
    const nearbySpy = vi.spyOn(api, 'fetchNearbyReports').mockResolvedValue({
      items: [
        {
          id: 'rep-99',
          condition: 'injured',
          species: 'dog',
          description: 'Bleeding paw near gate',
          coarse_location: { lat: 23.81, lng: 90.41 },
          exact_location: { lat: 23.81045, lng: 90.41255 },
          address_label: 'Banani Road 11',
          status: 'Pending',
          is_ai_suggestion: true,
          ai_confidence: 0.91,
          priority_score: 0.87,
          distance_km: 1.25,
          created_at: '2026-12-05T11:00:00Z',
        },
      ],
    });
    const acceptSpy = vi.spyOn(api, 'acceptReport').mockResolvedValue({
      status: 'Accepted',
    });

    renderWithAuth(<VolunteerDashboardPage />, {
      role: 'volunteer',
      isVolunteerOrAbove: true,
      session: { access_token: 'vol-jwt' } as AuthContextValue['session'],
      user: { id: 'vol-1' } as AuthContextValue['user'],
    });

    await waitFor(() => {
      expect(nearbySpy).toHaveBeenCalled();
    });

    expect(await screen.findByText(/bleeding paw near gate/i)).toBeInTheDocument();
    expect(screen.getByText('0.87')).toBeInTheDocument();
    expect(screen.getByText('1.25 km')).toBeInTheDocument();
    expect(screen.getByText(/23\.81045, 90\.41255/)).toBeInTheDocument();
    expect(screen.getByText(/AI suggestion · 91%/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /accept rescue/i }));

    await waitFor(() => {
      expect(acceptSpy).toHaveBeenCalledWith('vol-jwt', 'rep-99');
    });

    expect(
      await screen.findByText(/rescue accepted \(report id: rep-99\)/i),
    ).toBeInTheDocument();
  });
});
