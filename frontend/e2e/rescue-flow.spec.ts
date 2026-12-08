import { expect, test, type Page } from '@playwright/test';

const REPORT_ID = 'rpt-e2e-001';
const SUPABASE_STORAGE_KEY = 'sb-mock-project-auth-token';

async function seedSession(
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
    access_token: `mock-${opts.role}-jwt-token`,
    refresh_token: 'mock-refresh-token',
    expires_in: 3600,
    expires_at: expiresAt,
    token_type: 'bearer',
    user: {
      id: opts.userId,
      aud: 'authenticated',
      role: 'authenticated',
      email: opts.email,
      app_metadata: {
        provider: 'email',
        role: opts.role,
      },
      user_metadata: {
        full_name: opts.fullName,
      },
    },
  };

  await page.addInitScript(
    ({ key, value }) => {
      window.localStorage.setItem(key, JSON.stringify(value));
    },
    { key: SUPABASE_STORAGE_KEY, value: mockSession },
  );
}

test.describe('PawRescue End-to-End Flows', () => {
  test('1. splash -> home and back/reload behavior without splash loop', async ({
    page,
  }) => {
    await page.route('**/api/reports**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ items: [], page: 1, per_page: 20, total: 0 }),
      });
    });

    await page.goto('/');
    await expect(page.getByText('See it. Report it. Save a life.')).toBeVisible();

    await page.getByRole('link', { name: 'PawRescue' }).click();
    await expect(page).toHaveURL(/\/home$/);

    // Returning visit on '/' skips splash cleanly
    await page.goto('/');
    await expect(page).toHaveURL(/\/home$/);

    // Explicit link to /welcome still works, and browser back returns to /home
    await page.goto('/welcome');
    await expect(page.getByText('See it. Report it. Save a life.')).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/\/home$/);
  });

  test('2. enforces unauthorized access on /volunteer and /admin', async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem('pawrescue_seen_welcome', '1');
    });

    // Unauthenticated -> redirected to /auth
    await page.goto('/volunteer');
    await expect(page).toHaveURL(/\/auth$/);

    await page.goto('/admin');
    await expect(page).toHaveURL(/\/auth$/);

    // Signed-in public_user cannot access Admin Portal
    await seedSession(page, {
      userId: 'cit-001',
      email: 'citizen@pawrescue.org',
      role: 'public_user',
      fullName: 'Citizen User',
    });
    await page.route('https://mock-project.supabase.co/auth/v1/**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          id: 'cit-001',
          email: 'citizen@pawrescue.org',
          app_metadata: { role: 'public_user' },
        }),
      });
    });
    await page.goto('/admin');
    await expect(page).not.toHaveURL(/\/admin$/);
  });

  test('3. volunteer pending verification -> admin approves -> volunteer on duty', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem('pawrescue_seen_welcome', '1');
    });

    // Unverified public_user visiting /volunteer/pending sees awaiting verification screen
    await seedSession(page, {
      userId: 'vol-pending-1',
      email: 'pending@pawrescue.org',
      role: 'public_user',
      fullName: 'Pending Rescuer',
    });
    await page.route('https://mock-project.supabase.co/auth/v1/**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          id: 'vol-pending-1',
          email: 'pending@pawrescue.org',
          app_metadata: { role: 'public_user' },
        }),
      });
    });

    await page.goto('/volunteer/pending');
    await expect(
      page.getByRole('heading', { name: 'Awaiting verification' }),
    ).toBeVisible();

    // Admin signs in and approves volunteer on /admin
    let volunteerVerified = false;
    await seedSession(page, {
      userId: 'admin-001',
      email: 'admin@pawrescue.org',
      role: 'admin',
      fullName: 'Admin User',
    });
    await page.route('https://mock-project.supabase.co/auth/v1/**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          id: 'admin-001',
          email: 'admin@pawrescue.org',
          app_metadata: { role: 'admin' },
        }),
      });
    });
    await page.route('**/api/**', async (route) => {
      const url = new URL(route.request().url());
      const method = route.request().method();

      if (url.pathname === '/api/admin/volunteers' && method === 'GET') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            items: [
              {
                id: 'vol-pending-1',
                full_name: 'Pending Rescuer',
                role: 'volunteer',
                is_verified: volunteerVerified,
                area: 'Dhanmondi',
              },
            ],
          }),
        });
        return;
      }

      if (
        url.pathname === '/api/admin/volunteers/vol-pending-1/verify' &&
        method === 'PATCH'
      ) {
        volunteerVerified = true;
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ id: 'vol-pending-1', is_verified: true }),
        });
        return;
      }

      if (url.pathname === '/api/reports' && method === 'GET') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ items: [], page: 1, per_page: 20, total: 0 }),
        });
        return;
      }

      if (url.pathname === '/api/reports/nearby' && method === 'GET') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ items: [] }),
        });
        return;
      }

      if (url.pathname === '/api/volunteers/availability' && method === 'PATCH') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ is_on_duty: true }),
        });
        return;
      }

      await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    });

    await page.goto('/admin');
    await expect(page.getByRole('heading', { name: 'Admin Portal' })).toBeVisible();
    await expect(page.getByText('Pending Rescuer')).toBeVisible();
    await page.getByRole('button', { name: 'Approve' }).click();
    const reviewDialog = page.getByRole('dialog');
    await expect(reviewDialog).toBeVisible();
    await reviewDialog.getByRole('button', { name: 'Approve' }).click();
    await expect(page.getByText('Volunteer status updated.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reject' })).toHaveCount(0);

    // Verified volunteer opens /volunteer and toggles On-Duty
    await seedSession(page, {
      userId: 'vol-pending-1',
      email: 'pending@pawrescue.org',
      role: 'volunteer',
      fullName: 'Pending Rescuer',
    });
    await page.route('https://mock-project.supabase.co/auth/v1/**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          id: 'vol-pending-1',
          email: 'pending@pawrescue.org',
          app_metadata: { role: 'volunteer' },
        }),
      });
    });

    await page.goto('/volunteer');
    const onDutyBtn = page.getByRole('switch', { name: /on-duty/i });
    await expect(onDutyBtn).toBeVisible();
    await onDutyBtn.click();
    await expect(page.getByText('Availability updated.')).toBeVisible();
  });

  test('4. 4-step report -> AI brief -> accept (and 409 taken) -> in progress -> rescued -> live tracking', async ({
    page,
    context,
  }) => {
    let currentStatus: 'Pending' | 'Accepted' | 'In Progress' | 'Rescued' = 'Pending';
    let acceptCalls = 0;

    await page.addInitScript(() => {
      window.localStorage.setItem('pawrescue_seen_welcome', '1');
    });

    const baseBrief = {
      animal_detected: true,
      animal_count: 1,
      species_visible: 'dog',
      condition_summary_en: 'Dog resting near roadside with visible limp.',
      condition_summary_bn: 'রাস্তার পাশে কুকুরটি খুঁড়িয়ে হাঁটছে।',
      visible_injuries: [{ body_part: 'hind leg', description: 'limping' }],
      signs_of_distress: ['Possible signs of discomfort'],
      mobility: 'can_move',
      likely_situation: 'Possible minor traffic graze.',
      urgency: 0.82,
      confidence: 0.89,
      unclear_fields: [],
      suggested_equipment: [
        {
          item: 'blanket/towel',
          reason: 'Gentle restraint during approach',
          label: 'suggestion',
        },
      ],
      species_mismatch: false,
      species_mismatch_warning: null,
      is_ai_suggestion: true,
      model_status: 'ok',
    };

    const baseReport = {
      id: REPORT_ID,
      description: 'Injured stray dog near Dhanmondi Lake Gate 2',
      species: 'dog',
      condition: 'injured' as const,
      severity: 0.82,
      ai_confidence: 0.89,
      is_ai_suggestion: true,
      condition_summary_en: baseBrief.condition_summary_en,
      condition_summary_bn: baseBrief.condition_summary_bn,
      equipment_needed: ['blanket/towel'],
      distress_signs: baseBrief.signs_of_distress,
      mobility: baseBrief.mobility,
      ai_rescue_brief: baseBrief,
      coarse_location: { lat: 23.748, lng: 90.376 },
      address_label: 'Dhanmondi Lake Gate 2, Dhaka',
      image_urls: [],
      created_at: '2026-12-07T02:00:00Z',
    };

    await seedSession(page, {
      userId: 'vol-user-001',
      email: 'volunteer@pawrescue.org',
      role: 'volunteer',
      fullName: 'Amina Rahman',
    });

    await page.route('https://mock-project.supabase.co/auth/v1/**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          id: 'vol-user-001',
          email: 'volunteer@pawrescue.org',
          app_metadata: { role: 'volunteer' },
        }),
      });
    });

    await page.route('**/api/**', async (route) => {
      const url = new URL(route.request().url());
      const method = route.request().method();

      if (url.pathname === '/api/geocode/reverse' && method === 'GET') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            address_label: 'Dhanmondi Lake Gate 2, Dhaka',
            request_id: 'req-geo-1',
          }),
        });
        return;
      }

      if (url.pathname === '/api/triage' && method === 'POST') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ ...baseBrief, duplicate_candidates: [] }),
        });
        return;
      }

      if (url.pathname === '/api/reports' && method === 'POST') {
        currentStatus = 'Pending';
        await route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({
            report: { ...baseReport, status: currentStatus },
            ai_triage: baseBrief,
            request_id: 'req-create-1',
          }),
        });
        return;
      }

      if (url.pathname === '/api/reports/nearby' && method === 'GET') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            items: [
              {
                ...baseReport,
                status: currentStatus,
                exact_location: { lat: 23.7465, lng: 90.376 },
                distance_km: 0.42,
                priority_score: 0.91,
              },
            ],
            request_id: 'req-nearby-1',
          }),
        });
        return;
      }

      if (url.pathname === `/api/reports/${REPORT_ID}` && method === 'GET') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            ...baseReport,
            status: currentStatus,
            exact_location: { lat: 23.7465, lng: 90.376 },
          }),
        });
        return;
      }

      if (url.pathname === `/api/reports/${REPORT_ID}/accept` && method === 'POST') {
        acceptCalls += 1;
        if (acceptCalls > 1) {
          await route.fulfill({
            status: 409,
            contentType: 'application/json',
            body: JSON.stringify({
              error: { code: 'CONFLICT', message: 'Already accepted' },
              request_id: 'req-accept-409',
            }),
          });
          return;
        }
        currentStatus = 'Accepted';
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            id: REPORT_ID,
            status: currentStatus,
            request_id: 'req-accept-1',
          }),
        });
        return;
      }

      if (url.pathname === `/api/reports/${REPORT_ID}/status` && method === 'PATCH') {
        const body = route.request().postDataJSON() as { status: typeof currentStatus };
        currentStatus = body.status;
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            id: REPORT_ID,
            status: currentStatus,
            request_id: 'req-status-1',
          }),
        });
        return;
      }

      await route.fulfill({ status: 404, body: '{}' });
    });

    await page.context().grantPermissions(['geolocation']);
    await page.context().setGeolocation({ latitude: 23.7465, longitude: 90.376 });

    // 1. Citizen 4-step report wizard
    await page.goto('/report');
    await expect(page.getByRole('heading', { name: 'Report an Animal' })).toBeVisible();

    // Step 1 -> Step 2
    await page.getByRole('button', { name: 'Next' }).click();
    // Step 2: Location via GPS -> Step 3
    await page.getByRole('button', { name: 'Use My GPS' }).click();
    await expect(page.getByText('Location pinned on map.')).toBeVisible();
    await page.getByRole('button', { name: 'Next' }).click();
    // Step 3: Details -> Step 4 (Review with AI)
    await page.getByLabel('Description & Notes').fill(baseReport.description);
    await page.getByRole('button', { name: 'Review with AI' }).click();
    await expect(
      page.getByRole('heading', { name: 'AI Rescue Brief' }),
    ).toBeVisible();
    // Step 4: Submit -> Track live status
    await page.getByRole('button', { name: 'Submit Rescue Report' }).click();
    await expect(
      page.getByText(`Rescue report submitted successfully (ID: ${REPORT_ID}).`),
    ).toBeVisible();

    await page.getByRole('link', { name: 'Track live status' }).click();
    await expect(page).toHaveURL(new RegExp(`/track/${REPORT_ID}$`));
    await expect(page.getByText('Pending').first()).toBeVisible();

    // 2. Two volunteers open Case Detail while Pending; first accepts, second gets 409 Taken
    const secondVolunteerPage = await context.newPage();
    await seedSession(secondVolunteerPage, {
      userId: 'vol-user-002',
      email: 'vol2@pawrescue.org',
      role: 'volunteer',
      fullName: 'Second Volunteer',
    });
    await secondVolunteerPage.route(
      'https://mock-project.supabase.co/auth/v1/**',
      async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            id: 'vol-user-002',
            email: 'vol2@pawrescue.org',
            app_metadata: { role: 'volunteer' },
          }),
        });
      },
    );
    await secondVolunteerPage.route('**/api/**', async (route) => {
      const url = new URL(route.request().url());
      const method = route.request().method();
      if (url.pathname === `/api/reports/${REPORT_ID}` && method === 'GET') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            ...baseReport,
            status: 'Pending',
            exact_location: { lat: 23.7465, lng: 90.376 },
          }),
        });
        return;
      }
      if (url.pathname === `/api/reports/${REPORT_ID}/accept` && method === 'POST') {
        await route.fulfill({
          status: 409,
          contentType: 'application/json',
          body: JSON.stringify({
            error: { code: 'CONFLICT', message: 'Already accepted' },
            request_id: 'req-accept-409',
          }),
        });
        return;
      }
      await route.fulfill({ status: 404, body: '{}' });
    });

    await secondVolunteerPage.goto(`/cases/${REPORT_ID}`);
    await expect(
      secondVolunteerPage.getByRole('button', { name: 'Slide to accept rescue' }),
    ).toBeVisible();

    await page.goto(`/cases/${REPORT_ID}`);
    await expect(page.getByText(baseBrief.condition_summary_en)).toBeVisible();
    await expect(page.getByText('blanket/towel')).toBeVisible();

    await page.getByRole('button', { name: 'Slide to accept rescue' }).click();
    await expect(page.getByText('Accepted').first()).toBeVisible();

    // Second volunteer tries to accept and sees "Taken"
    await secondVolunteerPage
      .getByRole('button', { name: 'Slide to accept rescue' })
      .click();
    await expect(
      secondVolunteerPage.getByText(
        'Taken — another volunteer just accepted this case.',
      ),
    ).toBeVisible();
    await secondVolunteerPage.close();

    await page.getByRole('button', { name: 'Start rescue' }).click();
    await expect(page.getByText('In Progress').first()).toBeVisible();

    await page.getByRole('button', { name: 'Mark rescued' }).click();

    // 3. Reporter tracking page shows Rescued
    await page.goto(`/track/${REPORT_ID}`);
    await expect(page.getByText('Rescued').first()).toBeVisible();
  });

  test('5. navbar keyboard navigation (menu ArrowDown/Esc) and mobile floating bottom bar', async ({
    page,
  }) => {
    await seedSession(page, {
      id: 'citizen-e2e-nav',
      email: 'citizen@pawrescue.org',
      role: 'public_user',
      fullName: 'Amina Rahman',
    });
    await page.route('**/rest/v1/**', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
    });
    await page.route('**/api/**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ items: [], total: 0 }),
      });
    });

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/home');

    const accountBtn = page.getByRole('button', { name: 'Account menu' });
    await accountBtn.focus();
    await accountBtn.press('Enter');
    await expect(page.getByRole('menu', { name: 'Account menu' })).toBeVisible();
    await expect(
      page.getByRole('menuitem', { name: /Profile & Account/i }),
    ).toBeFocused();

    await page.keyboard.press('ArrowDown');
    await expect(
      page.getByRole('menuitem', { name: /About \/ Welcome/i }),
    ).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu', { name: 'Account menu' })).toBeHidden();
    await expect(accountBtn).toBeFocused();

    // Mobile floating bottom bar at 375px
    await page.setViewportSize({ width: 375, height: 812 });
    const mobileNav = page.getByRole('navigation', {
      name: 'Primary mobile navigation',
    });
    await expect(mobileNav).toBeVisible();
    await expect(
      mobileNav.getByRole('button', { name: 'Report an animal' }),
    ).toBeVisible();
  });
});
