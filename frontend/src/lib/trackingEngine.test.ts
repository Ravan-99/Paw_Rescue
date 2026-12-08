import { describe, expect, it, vi, afterEach } from 'vitest';
import {
  deriveArrivalStage,
  evaluateStaleness,
  interpolateAngle,
  interpolatePoint,
  normalizeAngleDelta,
  shouldPersistPosition,
  shouldRecomputeRoute,
  shouldSendPositionUpdate,
} from './trackingEngine';
import { computeBearingDegrees, fetchModeRoute, haversineMeters } from './routing';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('trackingEngine', () => {
  it('throttles position updates by interval, distance (>=5m), and heading delta (>=15deg)', () => {
    const t0 = 1_700_000_000_000;
    const base = {
      lat: 23.8103,
      lng: 90.4125,
      heading: 0,
      timestampMs: t0,
    };

    expect(shouldSendPositionUpdate(null, base)).toBe(true);

    // Too soon (1.5s later even if moved)
    expect(
      shouldSendPositionUpdate(base, {
        ...base,
        lat: 23.811,
        timestampMs: t0 + 1500,
      }),
    ).toBe(false);

    // Interval ok (4s later), negligible movement (<1m) and tiny heading change (5deg)
    expect(
      shouldSendPositionUpdate(base, {
        ...base,
        lat: 23.810305,
        heading: 5,
        timestampMs: t0 + 4000,
      }),
    ).toBe(false);

    // Interval ok (4s later), moved >= 5m (~22m north)
    expect(
      shouldSendPositionUpdate(base, {
        ...base,
        lat: 23.8105,
        heading: 0,
        timestampMs: t0 + 4000,
      }),
    ).toBe(true);

    // Interval ok (4s later), stationary but rotated >= 15deg across 0/360 wrap
    expect(
      shouldSendPositionUpdate(
        { ...base, heading: 350 },
        { ...base, heading: 12, timestampMs: t0 + 4000 },
      ),
    ).toBe(true);
  });

  it('normalizes 360-degree heading deltas across north boundary', () => {
    expect(normalizeAngleDelta(355, 5)).toBeCloseTo(10, 5);
    expect(normalizeAngleDelta(10, 350)).toBeCloseTo(20, 5);
    expect(interpolateAngle(350, 10, 0.5)).toBeCloseTo(0, 5);
  });

  it('interpolates coordinates linearly clamped between 0 and 1', () => {
    const from = { lat: 23.7, lng: 90.3 };
    const to = { lat: 23.8, lng: 90.4 };
    const mid = interpolatePoint(from, to, 0.5);
    expect(mid.lat).toBeCloseTo(23.75, 5);
    expect(mid.lng).toBeCloseTo(90.35, 5);
    expect(interpolatePoint(from, to, 2)).toEqual(to);
  });

  it('decides DB persistence cadence at 15s default', () => {
    const now = 100_000;
    expect(shouldPersistPosition(null, now)).toBe(true);
    expect(shouldPersistPosition(now - 5_000, now)).toBe(false);
    expect(shouldPersistPosition(now - 15_000, now)).toBe(true);
  });

  it('recomputes route only when deviated >= 50m or maxAge >= 45s', () => {
    const origin = { lat: 23.8103, lng: 90.4125 };
    const now = 200_000;
    expect(shouldRecomputeRoute(null, origin, null, now)).toBe(true);

    // Small movement (<10m) after 10s -> keep cached route
    expect(
      shouldRecomputeRoute(
        origin,
        { lat: 23.81035, lng: 90.41252 },
        now - 10_000,
        now,
      ),
    ).toBe(false);

    // Significant deviation (>100m) -> recompute
    expect(
      shouldRecomputeRoute(
        origin,
        { lat: 23.8115, lng: 90.4135 },
        now - 10_000,
        now,
      ),
    ).toBe(true);

    // Max cache age exceeded (50s) -> recompute
    expect(
      shouldRecomputeRoute(origin, origin, now - 50_000, now),
    ).toBe(true);
  });

  it('evaluates staleness threshold accurately', () => {
    const now = 1_700_000_030_000;
    expect(evaluateStaleness(null, now)).toEqual({ isStale: false, secondsAgo: null });
    expect(
      evaluateStaleness(new Date(now - 10_000).toISOString(), now, 25_000),
    ).toEqual({ isStale: false, secondsAgo: 10 });
    expect(
      evaluateStaleness(new Date(now - 28_000).toISOString(), now, 25_000),
    ).toEqual({ isStale: true, secondsAgo: 28 });
  });

  it('derives Uber arrival stages from report status, distance, and arrived_at', () => {
    expect(deriveArrivalStage('Pending')).toBe('pending');
    expect(deriveArrivalStage('Accepted')).toBe('accepted');
    expect(
      deriveArrivalStage('Accepted', { hasLiveFix: true, distanceKm: 1.5 }),
    ).toBe('on_the_way');
    expect(
      deriveArrivalStage('Accepted', { hasLiveFix: true, distanceKm: 0.15 }),
    ).toBe('arriving');
    expect(
      deriveArrivalStage('Accepted', {
        arrivedAt: '2026-12-08T10:00:00Z',
        distanceKm: 0.02,
      }),
    ).toBe('arrived');
    expect(deriveArrivalStage('In Progress')).toBe('in_progress');
    expect(deriveArrivalStage('Rescued')).toBe('rescued');
    expect(deriveArrivalStage('Cancelled')).toBe('cancelled');
  });

  it('computes accurate Haversine distance, bearing, and approx fallback route when API fails', async () => {
    const a = { lat: 23.7465, lng: 90.376 };
    const b = { lat: 23.7937, lng: 90.4066 };
    expect(haversineMeters(a, b)).toBeGreaterThan(5000);
    expect(computeBearingDegrees(a, b)).toBeGreaterThan(0);

    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('Network down'));
    const route = await fetchModeRoute(a, b, 'walking');
    expect(route.isApprox).toBe(true);
    expect(route.isRoadRoute).toBe(false);
    expect(route.points).toHaveLength(2);
    expect(route.durationMin).toBeGreaterThan(5);
  });
});
