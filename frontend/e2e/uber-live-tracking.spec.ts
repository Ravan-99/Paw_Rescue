import { expect, test, type Browser, type Page } from '@playwright/test';

const CASE_ID = '11111111-1111-4111-8111-111111111111';
const SUPABASE_STORAGE_KEY = 'sb-mock-project-auth-token';

interface SimState {
  status: 'Pending' | 'Accepted' | 'In Progress' | 'Rescued' | 'Cancelled';
  liveLocation: {
    case_id: string;
    volunteer_id: string;
    lat: number;
    lng: number;
    heading: number | null;
    speed: number | null;
    accuracy: number | null;
    transport_mode: 'walking' | 'bike' | 'car' | 'rickshaw';
    is_paused: boolean;
    arrived_at: string | null;
    client_ts: string;
    updated_at: string;
  } | null;
}

async function seedUserSession(
  page: Page,
  opts: {
    userId: string;
    email: string;
    role: 'public_user' | 'volunteer' | 'admin';
    fullName: string;
  },
) {
  const expiresAt = Math.floor(Date.now() / 1000) + 3600;
  const mockSession = {
    access_token: `mock-${opts.userId}-token`,
    refresh_token: 'mock-refresh-token',
    expires_in: 3600,
    expires_at: expiresAt,
    token_type: 'bearer',
    user: {
      id: opts.userId,
      aud: 'authenticated',
      role: 'authenticated',
      email: opts.email,
      app_metadata: { provider: 'email', role: opts.role },
      user_metadata: { full_name: opts.fullName },
    },
  };

  await page.addInitScript(
    ({ key, value }) => {
      window.localStorage.setItem('pawrescue_seen_welcome', '1');
      window.localStorage.setItem(key, JSON.stringify(value));
    },
    { key: SUPABASE_STORAGE_KEY, value: mockSession },
  );
}

async function attachApiMock(page: Page, state: SimState, actorRole: 'reporter' | 'volunteer' | 'outsider') {
  const coarseLoc = { lat: 23.747, lng: 90.376 };
  const exactLoc = { lat: 23.7465, lng: 90.3762 };

  await page.route('**/api/volunteers/availability**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        profile: {
          id: actorRole === 'volunteer' ? 'vol-1' : 'cit-1',
          role: actorRole === 'volunteer' ? 'volunteer' : 'public_user',
          full_name: actorRole === 'volunteer' ? 'Rafi Ahmed' : 'Citizen Reporter',
          is_verified: actorRole === 'volunteer',
          is_on_duty: true,
        },
      }),
    });
  });

  await page.route('**/api/route**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        points: [
          { lat: 23.732, lng: 90.362 },
          { lat: 23.739, lng: 90.369 },
          exactLoc,
        ],
        distance_km: 2.1,
        duration_s: 360,
        duration_min: 6,
        is_approx: false,
        provider: 'ors',
        mode: 'bike',
      }),
    });
  });

  await page.route(`**/api/reports/${CASE_ID}/live-location`, async (route) => {
    if (actorRole !== 'volunteer') {
      await route.fulfill({
        status: 403,
        contentType: 'application/json',
        body: JSON.stringify({ error: { code: 'FORBIDDEN', message: 'Not assigned' } }),
      });
      return;
    }
    const reqJson = route.request().postDataJSON() as Partial<NonNullable<SimState['liveLocation']>> & {
      arrived?: boolean;
    };
    const nowIso = new Date().toISOString();
    state.liveLocation = {
      case_id: CASE_ID,
      volunteer_id: 'vol-1',
      lat: Number(reqJson.lat ?? 23.738),
      lng: Number(reqJson.lng ?? 90.368),
      heading: reqJson.heading ?? 42,
      speed: reqJson.speed ?? 8,
      accuracy: reqJson.accuracy ?? 6,
      transport_mode: reqJson.transport_mode ?? 'bike',
      is_paused: Boolean(reqJson.is_paused),
      arrived_at: reqJson.arrived ? nowIso : state.liveLocation?.arrived_at ?? null,
      client_ts: reqJson.client_ts ?? nowIso,
      updated_at: nowIso,
    };
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ live_location: state.liveLocation }),
    });
  });

  await page.route(`**/api/reports/${CASE_ID}/live-state`, async (route) => {
    if (actorRole === 'outsider') {
      await route.fulfill({
        status: 403,
        contentType: 'application/json',
        body: JSON.stringify({ error: { code: 'FORBIDDEN', message: 'Non-participant blocked' } }),
      });
      return;
    }
    const isActive = state.status === 'Accepted' || state.status === 'In Progress';
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        report_id: CASE_ID,
        status: state.status,
        coarse_location: coarseLoc,
        exact_location: actorRole === 'volunteer' ? exactLoc : null,
        assigned_volunteer:
          state.status === 'Pending'
            ? null
            : { id: 'vol-1', first_name: 'Rafi', role: 'volunteer', is_verified: true },
        live_location: isActive ? state.liveLocation : null,
      }),
    });
  });

  await page.route(`**/api/reports/${CASE_ID}/status`, async (route) => {
    const body = route.request().postDataJSON() as { status: SimState['status'] };
    state.status = body.status;
    if (state.status === 'Rescued' || state.status === 'Cancelled') {
      state.liveLocation = null;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ status: state.status }),
    });
  });

  await page.route(`**/api/reports/${CASE_ID}/accept`, async (route) => {
    state.status = 'Accepted';
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ status: 'Accepted' }),
    });
  });

  await page.route(`**/api/reports/${CASE_ID}/release`, async (route) => {
    state.status = 'Pending';
    state.liveLocation = null;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ id: CASE_ID, status: 'Pending' }),
    });
  });

  await page.route(`**/api/reports/${CASE_ID}`, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        id: CASE_ID,
        species: 'Dog',
        condition: 'injured',
        severity: 0.91,
        ai_confidence: 0.93,
        is_ai_suggestion: true,
        condition_summary_en: 'Limping stray dog near lake footpath.',
        equipment_needed: ['Leash', 'First-aid kit', 'Muzzle'],
        coarse_location: coarseLoc,
        ...(actorRole === 'volunteer' ? { exact_location: exactLoc } : {}),
        address_label: 'Dhanmondi 27, Dhaka',
        status: state.status,
        image_urls: [],
        created_at: new Date(Date.now() - 6 * 60 * 1000).toISOString(),
      }),
    });
  });

  await page.route('**/api/reports/nearby**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        items: [
          {
            id: CASE_ID,
            species: 'Dog',
            condition: 'injured',
            severity: 0.91,
            ai_confidence: 0.93,
            is_ai_suggestion: true,
            description: 'Injured stray dog near lake gate',
            coarse_location: coarseLoc,
            exact_location: exactLoc,
            address_label: 'Dhanmondi 27, Dhaka',
            status: state.status,
            distance_km: 1.4,
            created_at: new Date(Date.now() - 6 * 60 * 1000).toISOString(),
          },
        ],
      }),
    });
  });

  await page.route('**/api/reports?**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        items: [
          {
            id: CASE_ID,
            species: 'Dog',
            condition: 'injured',
            severity: 0.91,
            ai_confidence: 0.93,
            is_ai_suggestion: true,
            description: 'Injured stray dog near lake gate',
            coarse_location: coarseLoc,
            address_label: 'Dhanmondi 27, Dhaka',
            status: state.status,
            image_urls: [],
            created_at: new Date(Date.now() - 6 * 60 * 1000).toISOString(),
          },
        ],
        page: 1,
        per_page: 50,
        total: 1,
      }),
    });
  });
}

async function createParticipantContext(
  browser: Browser,
  state: SimState,
  opts: {
    userId: string;
    email: string;
    role: 'public_user' | 'volunteer' | 'admin';
    fullName: string;
    actorRole: 'reporter' | 'volunteer' | 'outsider';
  },
) {
  const ctx = await browser.newContext({
    geolocation: { latitude: 23.738, longitude: 90.368 },
    permissions: ['geolocation'],
  });
  const page = await ctx.newPage();
  await seedUserSession(page, opts);
  await attachApiMock(page, state, opts.actorRole);
  return { ctx, page };
}

test.describe('Uber-Style Live Tracking Two-Context E2E', () => {
  test('reporter sees radar -> live volunteer approach via DEV simulator -> stop sharing -> rescued cleanup', async ({
    browser,
  }) => {
    const sharedState: SimState = {
      status: 'Pending',
      liveLocation: null,
    };

    const reporter = await createParticipantContext(browser, sharedState, {
      userId: 'cit-1',
      email: 'reporter@pawrescue.org',
      role: 'public_user',
      fullName: 'Amina Reporter',
      actorRole: 'reporter',
    });

    const volunteer = await createParticipantContext(browser, sharedState, {
      userId: 'vol-1',
      email: 'rafi@pawrescue.org',
      role: 'volunteer',
      fullName: 'Rafi Ahmed',
      actorRole: 'volunteer',
    });

    const outsider = await createParticipantContext(browser, sharedState, {
      userId: 'cit-outsider',
      email: 'other@pawrescue.org',
      role: 'public_user',
      fullName: 'Other User',
      actorRole: 'outsider',
    });

    try {
      // 1. Reporter views Pending case -> radar card, no volunteer marker
      await reporter.page.goto(`/track/${CASE_ID}`);
      await expect(reporter.page.getByTestId('pending-radar-card')).toBeVisible();
      await expect(reporter.page.getByTestId('assigned-volunteer-card')).toBeHidden();

      // 2. Volunteer claims the case & navigates on /cases/:id
      sharedState.status = 'Accepted';
      await volunteer.page.goto(`/cases/${CASE_ID}`);
      await expect(volunteer.page.getByTestId('volunteer-sharing-banner')).toBeVisible();

      // Trigger DEV Simulator one trip tick -> wait for POST /live-location
      await expect(volunteer.page.getByTestId('volunteer-simulator')).toBeVisible();
      const [liveLocResponse] = await Promise.all([
        volunteer.page.waitForResponse(
          (res) =>
            res.url().includes(`/api/reports/${CASE_ID}/live-location`) &&
            res.request().method() === 'POST',
        ),
        volunteer.page.getByTestId('sim-start-btn').click(),
      ]);
      expect(liveLocResponse.status()).toBe(200);

      // Reporter reloads/resyncs and sees Volunteer Rafi + ETA + Volunteer Marker
      await reporter.page.reload();
      await expect(reporter.page.getByTestId('assigned-volunteer-card')).toContainText('Rafi');
      await expect(reporter.page.getByTestId('track-eta-pill')).toBeVisible();
      await expect(reporter.page.getByTestId('track-headline')).toContainText(/Rafi is 6 min away/);

      // 3. Volunteer clicks Stop sharing -> wait for paused POST -> Reporter sees paused notice
      const [pausedResponse] = await Promise.all([
        volunteer.page.waitForResponse((res) => {
          if (
            !res.url().includes(`/api/reports/${CASE_ID}/live-location`) ||
            res.request().method() !== 'POST'
          ) {
            return false;
          }
          try {
            const payload = res.request().postDataJSON() as { is_paused?: boolean } | null;
            return payload?.is_paused === true;
          } catch {
            return false;
          }
        }),
        volunteer.page.getByTestId('stop-sharing-btn').click(),
      ]);
      expect(pausedResponse.status()).toBe(200);
      await expect(volunteer.page.getByTestId('volunteer-sharing-banner')).toContainText(
        /sharing paused/i,
      );
      await reporter.page.reload();
      await expect(reporter.page.getByTestId('tracking-staleness-banner')).toContainText(
        /paused/i,
      );

      // 4. Unauthorized 3rd-party user never receives live location or volunteer card
      await outsider.page.goto(`/track/${CASE_ID}`);
      await expect(outsider.page.getByTestId('track-eta-pill')).toBeHidden();

      // 5. Public Live Map renders coarse area privacy notice and never renders volunteer beacon
      await outsider.page.goto('/map');
      await expect(outsider.page.getByText(/rounded\/jittered/i)).toBeVisible();
      await expect(outsider.page.locator('.paw-volunteer-beacon-icon')).toHaveCount(0);

      // 6. Volunteer marks Rescued -> Reporter sees calm completion card and live position clears
      await volunteer.page.getByRole('button', { name: /Mark rescued/i }).click();
      await reporter.page.reload();
      await expect(reporter.page.getByTestId('rescued-completion-card')).toBeVisible();
      await expect(reporter.page.locator('.paw-volunteer-beacon-icon')).toHaveCount(0);
    } finally {
      await reporter.ctx.close();
      await volunteer.ctx.close();
      await outsider.ctx.close();
    }
  });

  test('volunteer without GPS permission sees translated notice and can still update status manually', async ({
    browser,
  }) => {
    const sharedState: SimState = {
      status: 'Accepted',
      liveLocation: null,
    };

    const ctx = await browser.newContext({
      permissions: [],
    });
    const page = await ctx.newPage();
    await seedUserSession(page, {
      userId: 'vol-1',
      email: 'rafi@pawrescue.org',
      role: 'volunteer',
      fullName: 'Rafi Ahmed',
    });
    await attachApiMock(page, sharedState, 'volunteer');
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: {
          watchPosition: (_ok: unknown, err: (e: { code: number; PERMISSION_DENIED: number; message: string }) => void) => {
            err({ code: 1, PERMISSION_DENIED: 1, message: 'User denied Geolocation' });
            return 1;
          },
          clearWatch: () => {},
        },
      });
    });

    try {
      await page.goto(`/cases/${CASE_ID}`);
      await expect(page.getByText(/Location permission denied/i)).toBeVisible();
      await page.getByRole('button', { name: /Start rescue/i }).click();
      await expect(page.getByText('In Progress').first()).toBeVisible();
    } finally {
      await ctx.close();
    }
  });
});
