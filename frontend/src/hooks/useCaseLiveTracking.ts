import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ApiError,
  fetchCaseLiveState,
  type AssignedVolunteerPublicInfo,
  type GeoPoint,
  type LiveStateResponse,
  type ReportStatus,
  type TransportMode,
  type VolunteerLiveLocationSnapshot,
} from '../lib/api';
import { fetchModeRoute, type RouteSummary } from '../lib/routing';
import { supabase } from '../lib/supabase';
import {
  deriveArrivalStage,
  evaluateStaleness,
  interpolateAngle,
  interpolatePoint,
  shouldRecomputeRoute,
  type ArrivalStage,
} from '../lib/trackingEngine';

export type TrackingConnectionState =
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'offline'
  | 'unauthorized';

export interface AnimatedVolunteerPosition {
  lat: number;
  lng: number;
  heading?: number | null;
  speed?: number | null;
  accuracy?: number | null;
  transportMode: TransportMode;
  isPaused: boolean;
  arrivedAt?: string | null;
  updatedAt: string;
}

export interface UseCaseLiveTrackingOptions {
  reportId: string | undefined;
  accessToken: string | null | undefined;
  reportStatus: ReportStatus | string | undefined;
  /** Target point for route computation (exact_location for volunteer/admin, coarse_location for reporter) */
  targetLocation: GeoPoint | null;
  enabled?: boolean;
}

export interface UseCaseLiveTrackingResult {
  liveState: LiveStateResponse | null;
  liveLocation: VolunteerLiveLocationSnapshot | null;
  animatedPosition: AnimatedVolunteerPosition | null;
  assignedVolunteer: AssignedVolunteerPublicInfo | null;
  route: RouteSummary | null;
  arrivalStage: ArrivalStage;
  staleness: { isStale: boolean; secondsAgo: number | null };
  connectionState: TrackingConnectionState;
  isOnline: boolean;
  resync: () => Promise<void>;
}

const ANIMATION_DURATION_MS = 950;
const STALE_THRESHOLD_MS = 25000;

export function useCaseLiveTracking({
  reportId,
  accessToken,
  reportStatus,
  targetLocation,
  enabled = true,
}: UseCaseLiveTrackingOptions): UseCaseLiveTrackingResult {
  const [liveState, setLiveState] = useState<LiveStateResponse | null>(null);
  const [liveLocation, setLiveLocation] = useState<VolunteerLiveLocationSnapshot | null>(null);
  const [animatedPosition, setAnimatedPosition] = useState<AnimatedVolunteerPosition | null>(null);
  const [route, setRoute] = useState<RouteSummary | null>(null);
  const [connectionState, setConnectionState] = useState<TrackingConnectionState>('connecting');
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator === 'undefined' ? true : navigator.onLine,
  );
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const currentPosRef = useRef<AnimatedVolunteerPosition | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const lastRouteOriginRef = useRef<GeoPoint | null>(null);
  const lastRouteTargetRef = useRef<GeoPoint | null>(null);
  const lastRouteMsRef = useRef<number | null>(null);
  const lastRouteModeRef = useRef<TransportMode | null>(null);
  const assignedVolunteerIdRef = useRef<string | null>(null);
  const resyncSeqRef = useRef(0);
  const reconnectAttemptRef = useRef(0);
  const isActiveCase =
    reportStatus === 'Accepted' || reportStatus === 'In Progress';

  const prefersReducedMotion =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const animateToSnapshot = useCallback(
    (next: VolunteerLiveLocationSnapshot | null) => {
      if (animFrameRef.current !== null) {
        cancelAnimationFrame(animFrameRef.current);
        animFrameRef.current = null;
      }

      if (!next) {
        currentPosRef.current = null;
        setAnimatedPosition(null);
        return;
      }

      const targetPos: AnimatedVolunteerPosition = {
        lat: next.lat,
        lng: next.lng,
        heading: next.heading ?? null,
        speed: next.speed ?? null,
        accuracy: next.accuracy ?? null,
        transportMode: next.transport_mode ?? 'bike',
        isPaused: Boolean(next.is_paused),
        arrivedAt: next.arrived_at ?? null,
        updatedAt: next.updated_at || next.client_ts || new Date().toISOString(),
      };

      const startPos = currentPosRef.current;
      if (!startPos || prefersReducedMotion) {
        currentPosRef.current = targetPos;
        setAnimatedPosition(targetPos);
        return;
      }

      const startTime = performance.now();
      const step = (frameNow: number) => {
        const elapsed = frameNow - startTime;
        const progress = Math.min(1, elapsed / ANIMATION_DURATION_MS);
        // Smooth ease-out cubic
        const eased = 1 - Math.pow(1 - progress, 3);
        const pt = interpolatePoint(
          { lat: startPos.lat, lng: startPos.lng },
          { lat: targetPos.lat, lng: targetPos.lng },
          eased,
        );
        const heading = interpolateAngle(startPos.heading, targetPos.heading, eased);
        const interpolated: AnimatedVolunteerPosition = {
          ...targetPos,
          lat: pt.lat,
          lng: pt.lng,
          heading: heading ?? targetPos.heading ?? null,
        };
        currentPosRef.current = interpolated;
        setAnimatedPosition(interpolated);

        if (progress < 1) {
          animFrameRef.current = requestAnimationFrame(step);
        } else {
          animFrameRef.current = null;
          currentPosRef.current = targetPos;
          setAnimatedPosition(targetPos);
        }
      };

      animFrameRef.current = requestAnimationFrame(step);
    },
    [prefersReducedMotion],
  );

  useEffect(() => {
    return () => {
      if (animFrameRef.current !== null) {
        cancelAnimationFrame(animFrameRef.current);
      }
    };
  }, []);

  // Browser online/offline tracking
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOnline = () => {
      setIsOnline(true);
      setConnectionState((prev) => (prev === 'offline' ? 'reconnecting' : prev));
    };
    const handleOffline = () => {
      setIsOnline(false);
      setConnectionState('offline');
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const resync = useCallback(async () => {
    if (!enabled || !reportId || !accessToken) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setConnectionState('offline');
      return;
    }

    const seq = ++resyncSeqRef.current;
    try {
      const state = await fetchCaseLiveState(accessToken, reportId);
      if (seq !== resyncSeqRef.current) return;
      assignedVolunteerIdRef.current = state.assigned_volunteer?.id ?? null;
      setLiveState(state);
      const nextLoc =
        state.status === 'Accepted' || state.status === 'In Progress'
          ? state.live_location ?? null
          : null;
      setLiveLocation(nextLoc);
      animateToSnapshot(nextLoc);
      setConnectionState((prev) =>
        prev === 'offline' ? 'offline' : 'connected',
      );
      reconnectAttemptRef.current = 0;
    } catch (err) {
      if (seq !== resyncSeqRef.current) return;
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        setConnectionState('unauthorized');
        setLiveLocation(null);
        animateToSnapshot(null);
        return;
      }
      setConnectionState((prev) => (prev === 'offline' ? 'offline' : 'reconnecting'));
    }
  }, [accessToken, animateToSnapshot, enabled, reportId]);

  // Initial sync & status-change resync
  useEffect(() => {
    void resync();
  }, [resync, reportStatus]);

  // Clear live position + route immediately when case closes
  useEffect(() => {
    if (!isActiveCase && reportStatus) {
      setLiveLocation(null);
      animateToSnapshot(null);
      setRoute(null);
    }
  }, [animateToSnapshot, isActiveCase, reportStatus]);

  // Supabase private Realtime channel subscription + fallback polling resync
  useEffect(() => {
    if (!enabled || !reportId || !accessToken || !isActiveCase) return;

    const client = supabase;
    let disposed = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let activeChannel: ReturnType<NonNullable<typeof supabase>['channel']> | null = null;

    const subscribe = () => {
      if (disposed || !client) return;
      const channel = client.channel(`case:${reportId}`, {
        config: { private: true },
      });
      activeChannel = channel;

      channel
        .on('broadcast', { event: 'location' }, ({ payload }) => {
          if (disposed || !payload || typeof payload !== 'object') return;
          const p = payload as Partial<VolunteerLiveLocationSnapshot>;
          if (typeof p.lat !== 'number' || typeof p.lng !== 'number') return;
          const expectedVolunteer = assignedVolunteerIdRef.current;
          if (expectedVolunteer && p.volunteer_id !== expectedVolunteer) {
            return;
          }
          const snapshot: VolunteerLiveLocationSnapshot = {
            case_id: p.case_id ?? reportId,
            volunteer_id: p.volunteer_id ?? '',
            lat: p.lat,
            lng: p.lng,
            heading: p.heading ?? null,
            speed: p.speed ?? null,
            accuracy: p.accuracy ?? null,
            transport_mode: p.transport_mode ?? 'bike',
            is_paused: Boolean(p.is_paused),
            arrived_at: p.arrived_at ?? null,
            client_ts: p.client_ts ?? new Date().toISOString(),
            updated_at: p.updated_at ?? p.client_ts ?? new Date().toISOString(),
          };
          setLiveLocation(snapshot);
          animateToSnapshot(snapshot);
          setConnectionState('connected');
        })
        .on('broadcast', { event: 'paused' }, ({ payload }) => {
          if (disposed || !payload || typeof payload !== 'object') return;
          const paused = Boolean((payload as { is_paused?: boolean }).is_paused);
          setLiveLocation((prev) => {
            if (!prev) return prev;
            const updated: VolunteerLiveLocationSnapshot = {
              ...prev,
              is_paused: paused,
              updated_at: new Date().toISOString(),
            };
            animateToSnapshot(updated);
            return updated;
          });
        })
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'volunteer_live_location',
            filter: `case_id=eq.${reportId}`,
          },
          (change) => {
            if (disposed) return;
            if (change.eventType === 'DELETE') {
              setLiveLocation(null);
              animateToSnapshot(null);
              return;
            }
            const nextRow = change.new as Partial<VolunteerLiveLocationSnapshot> | null;
            if (nextRow && typeof nextRow.lat === 'number' && typeof nextRow.lng === 'number') {
              const snapshot: VolunteerLiveLocationSnapshot = {
                case_id: nextRow.case_id ?? reportId,
                volunteer_id: nextRow.volunteer_id ?? '',
                lat: nextRow.lat,
                lng: nextRow.lng,
                heading: nextRow.heading ?? null,
                speed: nextRow.speed ?? null,
                accuracy: nextRow.accuracy ?? null,
                transport_mode: nextRow.transport_mode ?? 'bike',
                is_paused: Boolean(nextRow.is_paused),
                arrived_at: nextRow.arrived_at ?? null,
                client_ts: nextRow.client_ts ?? new Date().toISOString(),
                updated_at: nextRow.updated_at ?? new Date().toISOString(),
              };
              setLiveLocation(snapshot);
              animateToSnapshot(snapshot);
            }
          },
        )
        .subscribe((status) => {
          if (disposed) return;
          if (status === 'SUBSCRIBED') {
            reconnectAttemptRef.current = 0;
            setConnectionState(isOnline ? 'connected' : 'offline');
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
            setConnectionState(isOnline ? 'reconnecting' : 'offline');
            if (status !== 'CLOSED' && !retryTimer) {
              const attempt = Math.min(reconnectAttemptRef.current + 1, 5);
              reconnectAttemptRef.current = attempt;
              const backoffMs = Math.min(30000, 1500 * Math.pow(2, attempt - 1));
              retryTimer = setTimeout(() => {
                retryTimer = null;
                void client.removeChannel(channel);
                subscribe();
                void resync();
              }, backoffMs);
            }
          }
        });
    };

    subscribe();

    const fallbackInterval = setInterval(() => {
      if (!disposed) {
        void resync();
      }
    }, 15000);

    return () => {
      disposed = true;
      if (retryTimer) clearTimeout(retryTimer);
      clearInterval(fallbackInterval);
      if (activeChannel && client) {
        void client.removeChannel(activeChannel);
      }
    };
  }, [accessToken, animateToSnapshot, enabled, isActiveCase, isOnline, reportId, resync]);

  // Staleness tick every 2s while case is active
  useEffect(() => {
    if (!isActiveCase || !liveLocation) return;
    const id = setInterval(() => setNowMs(Date.now()), 2000);
    return () => clearInterval(id);
  }, [isActiveCase, liveLocation]);

  // Recompute route & ETA on >= 50m deviation, >= 45s elapsed, or transport mode change
  const effectiveTarget = useMemo(() => {
    if (liveState?.exact_location) return liveState.exact_location;
    if (targetLocation) return targetLocation;
    return liveState?.coarse_location ?? null;
  }, [liveState?.coarse_location, liveState?.exact_location, targetLocation]);

  useEffect(() => {
    if (!isActiveCase || !liveLocation || !effectiveTarget) return;

    const currentOrigin: GeoPoint = {
      lat: liveLocation.lat,
      lng: liveLocation.lng,
    };
    const mode: TransportMode = liveLocation.transport_mode ?? 'bike';
    const now = Date.now();
    const modeChanged = lastRouteModeRef.current !== mode;
    const prevTarget = lastRouteTargetRef.current;
    const targetChanged =
      !prevTarget ||
      Math.abs(prevTarget.lat - effectiveTarget.lat) > 0.0002 ||
      Math.abs(prevTarget.lng - effectiveTarget.lng) > 0.0002;

    const needsRecompute =
      modeChanged ||
      targetChanged ||
      shouldRecomputeRoute(lastRouteOriginRef.current, currentOrigin, lastRouteMsRef.current, now, {
        deviationMeters: 50,
        maxAgeMs: 45000,
      });

    if (!needsRecompute) return;

    const controller = new AbortController();

    void fetchModeRoute(currentOrigin, effectiveTarget, mode, controller.signal)
      .then((nextRoute) => {
        if (!controller.signal.aborted) {
          lastRouteOriginRef.current = currentOrigin;
          lastRouteTargetRef.current = effectiveTarget;
          lastRouteMsRef.current = Date.now();
          lastRouteModeRef.current = mode;
          setRoute(nextRoute);
        }
      })
      .catch(() => {
        // fetchModeRoute already includes straight-line fallback
      });

    return () => controller.abort();
  }, [effectiveTarget, isActiveCase, liveLocation]);

  const staleness = useMemo(() => {
    if (!isActiveCase || !liveLocation || liveLocation.is_paused) {
      return { isStale: false, secondsAgo: null };
    }
    return evaluateStaleness(
      liveLocation.updated_at || liveLocation.client_ts,
      nowMs,
      STALE_THRESHOLD_MS,
    );
  }, [isActiveCase, liveLocation, nowMs]);

  const arrivalStage = useMemo(() => {
    const status = (liveState?.status ?? reportStatus ?? 'Pending') as string;
    return deriveArrivalStage(status, {
      distanceKm: route?.distanceKm ?? null,
      durationMin: route?.durationMin ?? null,
      arrivedAt: liveLocation?.arrived_at ?? null,
      hasLiveFix: Boolean(liveLocation),
    });
  }, [
    liveLocation,
    liveState?.status,
    reportStatus,
    route?.distanceKm,
    route?.durationMin,
  ]);

  return {
    liveState,
    liveLocation,
    animatedPosition,
    assignedVolunteer: liveState?.assigned_volunteer ?? null,
    route,
    arrivalStage,
    staleness,
    connectionState,
    isOnline,
    resync,
  };
}
