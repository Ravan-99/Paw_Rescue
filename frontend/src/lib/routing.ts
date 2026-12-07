import type { GeoPoint } from './api';

export interface RouteSummary {
  points: GeoPoint[];
  distanceKm: number;
  durationMin: number;
  isRoadRoute: boolean;
}

const EARTH_RADIUS_KM = 6371;

export function haversineKm(a: GeoPoint, b: GeoPoint): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

function buildFallbackRoute(from: GeoPoint, to: GeoPoint): RouteSummary {
  const distanceKm = Math.max(0.1, haversineKm(from, to));
  const mid: GeoPoint = {
    lat: (from.lat + to.lat) / 2 + 0.0025,
    lng: (from.lng + to.lng) / 2 - 0.002,
  };
  // Assume ~18 km/h urban Dhaka rescue speed
  const durationMin = Math.max(2, Math.round((distanceKm / 18) * 60));
  return {
    points: [from, mid, to],
    distanceKm: Number(distanceKm.toFixed(1)),
    durationMin,
    isRoadRoute: false,
  };
}

export async function fetchRoadRoute(
  from: GeoPoint,
  to: GeoPoint,
  signal?: AbortSignal,
): Promise<RouteSummary> {
  const fallback = buildFallbackRoute(from, to);
  if (typeof fetch !== 'function') return fallback;

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 4000);
  if (signal) {
    signal.addEventListener('abort', () => controller.abort(), { once: true });
  }

  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${from.lng},${from.lat};${to.lng},${to.lat}?overview=full&geometries=geojson`;
    const resp = await fetch(url, { signal: controller.signal });
    if (!resp.ok) return fallback;
    const data = (await resp.json()) as {
      routes?: Array<{
        distance?: number;
        duration?: number;
        geometry?: { coordinates?: Array<[number, number]> };
      }>;
    };
    const route = data.routes?.[0];
    const coords = route?.geometry?.coordinates;
    if (!route || !Array.isArray(coords) || coords.length < 2) {
      return fallback;
    }

    const points: GeoPoint[] = coords.map(([lng, lat]) => ({ lat, lng }));
    const distanceKm =
      typeof route.distance === 'number'
        ? Math.max(0.1, Number((route.distance / 1000).toFixed(1)))
        : fallback.distanceKm;
    const durationMin =
      typeof route.duration === 'number'
        ? Math.max(1, Math.round(route.duration / 60))
        : fallback.durationMin;

    return {
      points,
      distanceKm,
      durationMin,
      isRoadRoute: true,
    };
  } catch {
    return fallback;
  } finally {
    window.clearTimeout(timeoutId);
  }
}
