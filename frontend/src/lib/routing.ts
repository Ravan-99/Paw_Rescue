import { getApiBaseUrl, type GeoPoint, type TransportMode } from './api';

export interface RouteSummary {
  points: GeoPoint[];
  distanceKm: number;
  durationMin: number;
  durationS?: number;
  isRoadRoute: boolean;
  isApprox?: boolean;
  provider?: string;
  mode?: TransportMode;
}

const EARTH_RADIUS_KM = 6371;
const MODE_SPEED_KMH: Record<TransportMode, number> = {
  walking: 4.5,
  rickshaw: 14.0,
  bike: 22.0,
  car: 24.0,
};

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

export function haversineMeters(a: GeoPoint, b: GeoPoint): number {
  return haversineKm(a, b) * 1000;
}

export function computeBearingDegrees(from: GeoPoint, to: GeoPoint): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const toDeg = (rad: number) => (rad * 180) / Math.PI;
  const phi1 = toRad(from.lat);
  const phi2 = toRad(to.lat);
  const dLambda = toRad(to.lng - from.lng);
  const y = Math.sin(dLambda) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);
  return ((toDeg(Math.atan2(y, x)) % 360) + 360) % 360;
}

function buildFallbackRoute(
  from: GeoPoint,
  to: GeoPoint,
  mode: TransportMode = 'bike',
): RouteSummary {
  const distanceKm = Math.max(0.05, haversineKm(from, to));
  const speed = MODE_SPEED_KMH[mode] ?? 20;
  const durationS = Math.max(10, Math.round((distanceKm / speed) * 3600));
  const durationMin = Math.max(1, Math.round(durationS / 60));
  return {
    points: [from, to],
    distanceKm: Number(distanceKm.toFixed(2)),
    durationMin,
    durationS,
    isRoadRoute: false,
    isApprox: true,
    provider: 'approx',
    mode,
  };
}

export async function fetchModeRoute(
  from: GeoPoint,
  to: GeoPoint,
  mode: TransportMode = 'bike',
  signal?: AbortSignal,
): Promise<RouteSummary> {
  const fallback = buildFallbackRoute(from, to, mode);
  if (typeof fetch !== 'function') return fallback;

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 5000);
  if (signal) {
    signal.addEventListener('abort', () => controller.abort(), { once: true });
  }

  try {
    const baseUrl = getApiBaseUrl().replace(/\/+$/, '');
    const qs = new URLSearchParams({
      from_lat: String(from.lat),
      from_lng: String(from.lng),
      to_lat: String(to.lat),
      to_lng: String(to.lng),
      mode,
    });
    const resp = await fetch(`${baseUrl}/api/route?${qs.toString()}`, {
      signal: controller.signal,
    });
    if (!resp.ok) return fallback;

    const data = (await resp.json()) as {
      points?: GeoPoint[];
      distance_km?: number;
      duration_min?: number;
      duration_s?: number;
      is_approx?: boolean;
      provider?: string;
      mode?: TransportMode;
    };

    if (!Array.isArray(data.points) || data.points.length < 2) {
      return fallback;
    }

    return {
      points: data.points,
      distanceKm:
        typeof data.distance_km === 'number'
          ? data.distance_km
          : fallback.distanceKm,
      durationMin:
        typeof data.duration_min === 'number'
          ? Math.max(1, data.duration_min)
          : fallback.durationMin,
      durationS: data.duration_s ?? fallback.durationS,
      isRoadRoute: !data.is_approx,
      isApprox: Boolean(data.is_approx),
      provider: data.provider,
      mode: data.mode ?? mode,
    };
  } catch {
    return fallback;
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export async function fetchRoadRoute(
  from: GeoPoint,
  to: GeoPoint,
  signal?: AbortSignal,
): Promise<RouteSummary> {
  const fallback = buildFallbackRoute(from, to, 'bike');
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
      isApprox: false,
      provider: 'osrm',
    };
  } catch {
    return fallback;
  } finally {
    window.clearTimeout(timeoutId);
  }
}
