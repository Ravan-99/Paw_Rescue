import { expect, test, type Page } from '@playwright/test';

const REPORT_ID = 'rpt-e2e-001';
const SUPABASE_STORAGE_KEY = 'sb-mock-project-auth-token';

async function seedVolunteerSession(page: Page) {
  const expiresAt = Math.floor(Date.now() / 1000) + 3600;
  const mockSession = {
    access_token: 'mock-volunteer-jwt-token',
    refresh_token: 'mock-refresh-token',
    expires_in: 3600,
    expires_at: expiresAt,
    token_type: 'bearer',
    user: {
      id: 'vol-user-001',
      aud: 'authenticated',
      role: 'authenticated',
      email: 'volunteer@pawrescue.org',
      app_metadata: {
        provider: 'email',
        role: 'volunteer',
      },
      user_metadata: {
        full_name: 'Amina Rahman',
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

test.describe('PawRescue End-to-End Rescue Flow', () => {
  test('report -> accept -> in progress -> rescued', async ({ page }) => {
    let currentStatus: 'Pending' | 'Accepted' | 'In Progress' | 'Rescued' = 'Pending';

    const baseReport = {
      id: REPORT_ID,
      description: 'Injured stray dog near Dhanmondi Lake Gate 2',
      species: 'dog',
      condition: 'injured' as const,
      severity: 0.85,
      ai_confidence: 0.91,
      is_ai_suggestion: true,
      coarse_location: { lat: 23.748, lng: 90.376 },
      address_label: 'Dhanmondi Lake Gate 2, Dhaka',
      image_urls: [],
      created_at: '2026-12-05T19:00:00Z',
    };

    await seedVolunteerSession(page);

    // Mock Supabase auth endpoints in case background refresh is triggered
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

    // Mock all /api/* backend calls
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

      if (url.pathname === '/api/reports' && method === 'POST') {
        currentStatus = 'Pending';
        await route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({
            report: { ...baseReport, status: currentStatus },
            ai_triage: {
              is_ai_suggestion: true,
              model_status: 'degraded_manual_triage',
            },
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
                priority_score: 0.89,
                duplicate_candidates: [],
              },
            ],
            request_id: 'req-nearby-1',
          }),
        });
        return;
      }

      if (url.pathname === `/api/reports/${REPORT_ID}/accept` && method === 'POST') {
        currentStatus = 'Accepted';
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            id: REPORT_ID,
            status: 'Accepted',
            request_id: 'req-accept-1',
          }),
        });
        return;
      }

      if (url.pathname === '/api/reports' && method === 'GET') {
        const statusParam = url.searchParams.get('status');
        const matches = !statusParam || statusParam === currentStatus;
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            items: matches ? [{ ...baseReport, status: currentStatus }] : [],
            page: 1,
            per_page: 50,
            total: matches ? 1 : 0,
            request_id: 'req-list-1',
          }),
        });
        return;
      }

      await route.fulfill({ status: 404, body: '{}' });
    });

    await page.context().grantPermissions(['geolocation']);
    await page.context().setGeolocation({ latitude: 23.7465, longitude: 90.376 });

    // 1. Report: Citizen submits an animal rescue report
    await page.goto('/report');
    await expect(page.getByRole('heading', { name: 'Report an Animal' })).toBeVisible();

    await page.getByLabel('Animal Condition').selectOption('injured');
    await page.getByLabel('Description & Notes').fill(baseReport.description);
    await page.getByRole('button', { name: 'Use My GPS' }).click();
    await expect(page.getByText('Location pinned on map.')).toBeVisible();
    await page.getByLabel('Landmark / Address (optional)').fill('Dhanmondi Lake Gate 2, Dhaka');

    await page.getByRole('button', { name: 'Submit Rescue Report' }).click();
    await expect(page.getByText(`Rescue report submitted successfully (ID: ${REPORT_ID}).`)).toBeVisible();

    // 2. Accept: Verified volunteer views nearby queue and accepts the rescue
    await page.goto('/volunteer');
    await expect(page.getByRole('heading', { name: 'Volunteer Dashboard' })).toBeVisible();
    await expect(page.getByText(baseReport.description)).toBeVisible();
    await expect(page.getByText('23.74650, 90.37600')).toBeVisible();

    await page.getByRole('button', { name: 'Accept Rescue' }).click();
    await expect(page.getByText(`Rescue accepted (Report ID: ${REPORT_ID}).`)).toBeVisible();

    // 3. In Progress -> Rescued: Verify lifecycle progression on the Live Map
    await page.goto('/map');
    await expect(page.getByRole('heading', { name: 'Live Rescue Map' })).toBeVisible();

    // Accepted filter shows the accepted report
    await page.getByRole('button', { name: 'Accepted', exact: true }).click();
    await expect(page.getByText(baseReport.description)).toBeVisible();

    // Simulate backend transition to In Progress and filter
    currentStatus = 'In Progress';
    await page.getByRole('button', { name: 'In Progress', exact: true }).click();
    await expect(page.getByText(baseReport.description)).toBeVisible();
    await expect(page.locator('.size-badge', { hasText: 'In Progress' })).toBeVisible();

    // Simulate backend transition to Rescued and filter
    currentStatus = 'Rescued';
    await page.getByRole('button', { name: 'Rescued', exact: true }).click();
    await expect(page.getByText(baseReport.description)).toBeVisible();
    await expect(page.locator('.size-badge', { hasText: 'Rescued' })).toBeVisible();
  });
});
