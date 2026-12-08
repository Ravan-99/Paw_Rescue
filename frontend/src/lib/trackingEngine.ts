import type { GeoPoint } from './api';
import { haversineMeters } from './routing';

export interface PositionSample {
  lat: number;
  lng: number;
  heading?: number | null;
  speed?: number | null;
  accuracy?: number | null;
  timestampMs: number;
}

export type ArrivalStage =
  | 'pending'
  | 'accepted'
  | 'on_the_way'
  | 'arriving'
  | 'arrived'
  | 'in_progress'
  | 'rescued'
  | 'cancelled';

export function normalizeAngleDelta(a: number, b: number): number {
  const diff = Math.abs((((a - b) % 360) + 540) % 360 - 180);
  return diff;
}

/**
 * Throttle volunteer GPS broadcasts: emit at most once per minIntervalMs AND
 * only if moved >= minDistanceMeters or heading changed >= minHeadingDeltaDeg.
 */
export function shouldSendPositionUpdate(
  prev: PositionSample | null,
  next: PositionSample,
  opts: {
    minIntervalMs?: number;
    minDistanceMeters?: number;
    minHeadingDeltaDeg?: number;
  } = {},
): boolean {
  if (!prev) return true;
  const minIntervalMs = opts.minIntervalMs ?? 3500;
  const minDistanceMeters = opts.minDistanceMeters ?? 5;
  const minHeadingDeltaDeg = opts.minHeadingDeltaDeg ?? 15;

  if (next.timestampMs - prev.timestampMs < minIntervalMs) {
    return false;
  }

  const movedMeters = haversineMeters(
    { lat: prev.lat, lng: prev.lng },
    { lat: next.lat, lng: next.lng },
  );
  if (movedMeters >= minDistanceMeters) {
    return true;
  }

  if (
    typeof prev.heading === 'number' &&
    typeof next.heading === 'number' &&
    normalizeAngleDelta(prev.heading, next.heading) >= minHeadingDeltaDeg
  ) {
    return true;
  }

  return false;
}

export function shouldPersistPosition(
  lastPersistMs: number | null,
  nowMs: number,
  minPersistIntervalMs = 15_000,
): boolean {
  if (lastPersistMs === null) return true;
  return nowMs - lastPersistMs >= minPersistIntervalMs;
}

export function shouldRecomputeRoute(
  lastRouteOrigin: GeoPoint | null,
  currentOrigin: GeoPoint,
  lastRouteMs: number | null,
  nowMs: number,
  opts: { deviationMeters?: number; maxAgeMs?: number } = {},
): boolean {
  if (!lastRouteOrigin || lastRouteMs === null) return true;
  const deviationMeters = opts.deviationMeters ?? 50;
  const maxAgeMs = opts.maxAgeMs ?? 45_000;

  if (nowMs - lastRouteMs >= maxAgeMs) return true;
  return haversineMeters(lastRouteOrigin, currentOrigin) >= deviationMeters;
}

export function interpolatePoint(
  from: GeoPoint,
  to: GeoPoint,
  t: number,
): GeoPoint {
  const clamped = Math.max(0, Math.min(1, t));
  return {
    lat: from.lat + (to.lat - from.lat) * clamped,
    lng: from.lng + (to.lng - from.lng) * clamped,
  };
}

export function interpolateAngle(
  fromDeg: number | null | undefined,
  toDeg: number | null | undefined,
  t: number,
): number | undefined {
  if (typeof toDeg !== 'number' || !Number.isFinite(toDeg)) {
    return typeof fromDeg === 'number' ? fromDeg : undefined;
  }
  if (typeof fromDeg !== 'number' || !Number.isFinite(fromDeg)) {
    return ((toDeg % 360) + 360) % 360;
  }
  const clamped = Math.max(0, Math.min(1, t));
  const delta = (((toDeg - fromDeg) % 360) + 540) % 360 - 180;
  return (((fromDeg + delta * clamped) % 360) + 360) % 360;
}

export function deriveArrivalStage(
  reportStatus: string,
  params: {
    distanceKm?: number | null;
    durationMin?: number | null;
    arrivedAt?: string | null;
    hasLiveFix?: boolean;
  } = {},
): ArrivalStage {
  const normalized = reportStatus.trim().toLowerCase();
  if (normalized === 'pending') return 'pending';
  if (normalized === 'rescued') return 'rescued';
  if (normalized === 'cancelled') return 'cancelled';
  if (normalized === 'in progress') return 'in_progress';
  if (normalized === 'accepted') {
    if (params.arrivedAt) return 'arrived';
    if (
      typeof params.distanceKm === 'number' &&
      params.distanceKm <= 0.2
    ) {
      return 'arriving';
    }
    if (
      params.hasLiveFix ||
      (typeof params.durationMin === 'number' && params.durationMin >= 0)
    ) {
      return 'on_the_way';
    }
    return 'accepted';
  }
  return 'pending';
}

export function evaluateStaleness(
  lastUpdateIso: string | null | undefined,
  nowMs: number,
  staleThresholdMs = 25_000,
): { isStale: boolean; secondsAgo: number | null } {
  if (!lastUpdateIso) {
    return { isStale: false, secondsAgo: null };
  }
  const parsed = Date.parse(lastUpdateIso);
  if (Number.isNaN(parsed)) {
    return { isStale: false, secondsAgo: null };
  }
  const diffMs = Math.max(0, nowMs - parsed);
  return {
    isStale: diffMs >= staleThresholdMs,
    secondsAgo: Math.floor(diffMs / 1000),
  };
}
