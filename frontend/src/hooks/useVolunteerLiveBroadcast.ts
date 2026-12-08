import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ApiError,
  updateCaseLiveLocation,
  type GeoPoint,
  type ReportStatus,
  type TransportMode,
} from '../lib/api';
import { computeBearingDegrees } from '../lib/routing';
import { supabase } from '../lib/supabase';
import {
  shouldPersistPosition,
  shouldSendPositionUpdate,
  type PositionSample,
} from '../lib/trackingEngine';

export type GpsBroadcastStatus =
  | 'idle'
  | 'requesting'
  | 'active'
  | 'paused'
  | 'denied'
  | 'unavailable'
  | 'low_accuracy'
  | 'insecure_context';

export interface UseVolunteerLiveBroadcastOptions {
  reportId: string | undefined;
  accessToken: string | null | undefined;
  volunteerId: string | null | undefined;
  reportStatus: ReportStatus | string | undefined;
  enabled: boolean;
}

export interface UseVolunteerLiveBroadcastResult {
  isSharing: boolean;
  isPaused: boolean;
  gpsStatus: GpsBroadcastStatus;
  wakeLockActive: boolean;
  isBackgrounded: boolean;
  transportMode: TransportMode;
  lastSentPosition: GeoPoint | null;
  lastAccuracyMeters: number | null;
  lastError: string | null;
  arrivedMarked: boolean;
  setTransportMode: (mode: TransportMode) => void;
  startSharing: () => void;
  stopSharing: () => Promise<void>;
  markArrivedOnScene: () => Promise<void>;
  pushSimulatedSample: (
    sample: {
      lat: number;
      lng: number;
      heading?: number | null;
      speed?: number | null;
      accuracy?: number | null;
      arrived?: boolean;
      isPaused?: boolean;
      transportMode?: TransportMode;
      forcePersist?: boolean;
    },
  ) => Promise<void>;
}

const TRANSPORT_STORAGE_KEY = 'pawrescue_transport_mode';
const LOW_ACCURACY_THRESHOLD_METERS = 150;

function readInitialTransportMode(): TransportMode {
  if (typeof window === 'undefined') return 'bike';
  try {
    const raw = window.localStorage.getItem(TRANSPORT_STORAGE_KEY);
    if (raw === 'walking' || raw === 'bike' || raw === 'car' || raw === 'rickshaw') {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return 'bike';
}

export function useVolunteerLiveBroadcast({
  reportId,
  accessToken,
  volunteerId,
  reportStatus,
  enabled,
}: UseVolunteerLiveBroadcastOptions): UseVolunteerLiveBroadcastResult {
  const isActiveCase =
    reportStatus === 'Accepted' || reportStatus === 'In Progress';

  const [isSharing, setIsSharing] = useState<boolean>(false);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [gpsStatus, setGpsStatus] = useState<GpsBroadcastStatus>('idle');
  const [wakeLockActive, setWakeLockActive] = useState<boolean>(false);
  const [isBackgrounded, setIsBackgrounded] = useState<boolean>(
    typeof document !== 'undefined' && document.visibilityState === 'hidden',
  );
  const [transportMode, setTransportModeState] = useState<TransportMode>(
    readInitialTransportMode,
  );
  const [lastSentPosition, setLastSentPosition] = useState<GeoPoint | null>(null);
  const [lastAccuracyMeters, setLastAccuracyMeters] = useState<number | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const [arrivedMarked, setArrivedMarked] = useState<boolean>(false);

  const channelRef = useRef<ReturnType<NonNullable<typeof supabase>['channel']> | null>(null);
  const channelSubscribedRef = useRef<boolean>(false);
  const lastSampleRef = useRef<PositionSample | null>(null);
  const lastPersistMsRef = useRef<number | null>(null);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);
  const userStoppedRef = useRef<boolean>(false);

  const setTransportMode = useCallback((mode: TransportMode) => {
    setTransportModeState(mode);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(TRANSPORT_STORAGE_KEY, mode);
      } catch {
        // ignore storage errors
      }
    }
  }, []);

  // Auto-enable sharing when assigned volunteer opens an active case (unless explicitly paused)
  useEffect(() => {
    if (!enabled || !isActiveCase || !reportId || !accessToken) {
      setIsSharing(false);
      setIsPaused(false);
      setGpsStatus('idle');
      setArrivedMarked(false);
      lastSampleRef.current = null;
      lastPersistMsRef.current = null;
      return;
    }
    if (!userStoppedRef.current) {
      setIsSharing(true);
      setIsPaused(false);
    }
  }, [accessToken, enabled, isActiveCase, reportId]);

  // Connect private Realtime channel for low-latency broadcasts while active
  useEffect(() => {
    if (!enabled || !isActiveCase || !reportId || !supabase) return;
    const client = supabase;
    const channel = client.channel(`case:${reportId}`, {
      config: { private: true },
    });
    channelRef.current = channel;
    channelSubscribedRef.current = false;

    channel.subscribe((status) => {
      channelSubscribedRef.current = status === 'SUBSCRIBED';
    });

    return () => {
      channelSubscribedRef.current = false;
      channelRef.current = null;
      void client.removeChannel(channel);
    };
  }, [enabled, isActiveCase, reportId]);

  // Wake Lock & visibility monitoring while sharing
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const nav = navigator as Navigator & {
      wakeLock?: {
        request: (type: 'screen') => Promise<{
          release: () => Promise<void>;
          addEventListener?: (event: string, cb: () => void) => void;
        }>;
      };
    };

    let disposed = false;

    const requestWakeLock = async () => {
      if (!enabled || !isActiveCase || !isSharing || isPaused || disposed) return;
      if (document.visibilityState !== 'visible') return;
      if (!nav.wakeLock) return;
      try {
        const sentinel = await nav.wakeLock.request('screen');
        if (disposed) {
          await sentinel.release().catch(() => {});
          return;
        }
        wakeLockRef.current = sentinel;
        setWakeLockActive(true);
        sentinel.addEventListener?.('release', () => {
          setWakeLockActive(false);
        });
      } catch {
        setWakeLockActive(false);
      }
    };

    const releaseWakeLock = async () => {
      if (wakeLockRef.current) {
        try {
          await wakeLockRef.current.release();
        } catch {
          // ignore
        }
        wakeLockRef.current = null;
      }
      setWakeLockActive(false);
    };

    const onVisibilityChange = () => {
      const hidden = document.visibilityState === 'hidden';
      setIsBackgrounded(hidden);
      if (!hidden) {
        void requestWakeLock();
      }
    };

    if (enabled && isActiveCase && isSharing && !isPaused) {
      void requestWakeLock();
    } else {
      void releaseWakeLock();
    }

    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      void releaseWakeLock();
    };
  }, [enabled, isActiveCase, isPaused, isSharing]);

  const sendLocationSample = useCallback(
    async (opts: {
      lat: number;
      lng: number;
      heading?: number | null;
      speed?: number | null;
      accuracy?: number | null;
      isPaused?: boolean;
      arrived?: boolean;
      transportMode?: TransportMode;
      bypassThrottle?: boolean;
      forcePersist?: boolean;
    }) => {
      if (!reportId || !accessToken || !isActiveCase) return;
      if (userStoppedRef.current && opts.isPaused !== true) {
        return;
      }

      const now = Date.now();
      const prev = lastSampleRef.current;
      const computedHeading =
        opts.heading !== undefined && opts.heading !== null && Number.isFinite(opts.heading)
          ? ((opts.heading % 360) + 360) % 360
          : prev
            ? computeBearingDegrees(
                { lat: prev.lat, lng: prev.lng },
                { lat: opts.lat, lng: opts.lng },
              )
            : null;

      const nextSample: PositionSample = {
        lat: opts.lat,
        lng: opts.lng,
        heading: computedHeading,
        speed: opts.speed ?? null,
        accuracy: opts.accuracy ?? null,
        timestampMs: now,
      };

      if (
        !opts.bypassThrottle &&
        !shouldSendPositionUpdate(prev, nextSample, {
          minIntervalMs: 3500,
          minDistanceMeters: 5,
          minHeadingDeltaDeg: 15,
        })
      ) {
        return;
      }

      lastSampleRef.current = nextSample;
      setLastSentPosition({ lat: opts.lat, lng: opts.lng });
      if (typeof opts.accuracy === 'number') {
        setLastAccuracyMeters(Math.round(opts.accuracy));
      }

      const mode = opts.transportMode ?? transportMode;
      const nowIso = new Date(now).toISOString();
      const pausedFlag = opts.isPaused ?? isPaused;

      // 1. Low-latency Realtime broadcast
      if (channelRef.current && channelSubscribedRef.current) {
        void channelRef.current.send({
          type: 'broadcast',
          event: 'location',
          payload: {
            case_id: reportId,
            volunteer_id: volunteerId ?? '',
            lat: opts.lat,
            lng: opts.lng,
            heading: computedHeading,
            speed: opts.speed ?? null,
            accuracy: opts.accuracy ?? null,
            transport_mode: mode,
            is_paused: pausedFlag,
            arrived_at: opts.arrived || arrivedMarked ? nowIso : null,
            client_ts: nowIso,
            updated_at: nowIso,
          },
        });
      }

      // 2. Lower-cadence durable backend persistence (or immediate on state transition)
      const shouldPersist =
        Boolean(opts.forcePersist) ||
        Boolean(opts.arrived) ||
        lastPersistMsRef.current === null ||
        shouldPersistPosition(lastPersistMsRef.current, now, 15000);

      if (shouldPersist) {
        lastPersistMsRef.current = now;
        try {
          await updateCaseLiveLocation(accessToken, reportId, {
            lat: opts.lat,
            lng: opts.lng,
            heading: computedHeading,
            speed: opts.speed ?? null,
            accuracy: opts.accuracy ?? null,
            transport_mode: mode,
            is_paused: pausedFlag,
            arrived: Boolean(opts.arrived),
            client_ts: nowIso,
          });
          setLastError(null);
        } catch (err) {
          if (err instanceof ApiError && (err.status === 403 || err.status === 409)) {
            setIsSharing(false);
            setLastError(err.message);
          }
        }
      }
    },
    [
      accessToken,
      arrivedMarked,
      isActiveCase,
      isPaused,
      reportId,
      transportMode,
      volunteerId,
    ],
  );

  // Geolocation watchPosition loop
  useEffect(() => {
    if (!enabled || !isActiveCase || !isSharing || isPaused) return;
    if (typeof window === 'undefined') return;

    if (!window.isSecureContext) {
      setGpsStatus('insecure_context');
      setLastError('HTTPS or localhost is required for live GPS location.');
      return;
    }

    if (!('geolocation' in navigator)) {
      setGpsStatus('unavailable');
      setLastError('Geolocation is not supported by this browser.');
      return;
    }

    setGpsStatus('requesting');
    const watchId = navigator.geolocation.watchPosition(
      (position) => {
        const { latitude, longitude, heading, speed, accuracy } = position.coords;
        const lowAcc =
          typeof accuracy === 'number' && accuracy > LOW_ACCURACY_THRESHOLD_METERS;
        setGpsStatus(lowAcc ? 'low_accuracy' : 'active');
        setLastError(null);
        void sendLocationSample({
          lat: latitude,
          lng: longitude,
          heading: heading ?? null,
          speed: speed ?? null,
          accuracy: accuracy ?? null,
          isPaused: false,
        });
      },
      (geoErr) => {
        if (geoErr.code === geoErr.PERMISSION_DENIED) {
          setGpsStatus('denied');
          setIsSharing(false);
          setLastError(geoErr.message || 'Location permission denied.');
        } else if (geoErr.code === geoErr.POSITION_UNAVAILABLE) {
          setGpsStatus('unavailable');
          setLastError(geoErr.message || 'GPS position unavailable.');
        } else {
          setGpsStatus('unavailable');
          setLastError(geoErr.message || 'GPS signal timed out.');
        }
      },
      {
        enableHighAccuracy: true,
        maximumAge: 3000,
        timeout: 12000,
      },
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, [enabled, isActiveCase, isPaused, isSharing, sendLocationSample]);

  const startSharing = useCallback(() => {
    userStoppedRef.current = false;
    setIsPaused(false);
    setIsSharing(true);
    setLastError(null);
    if (channelRef.current && channelSubscribedRef.current) {
      void channelRef.current.send({
        type: 'broadcast',
        event: 'paused',
        payload: { is_paused: false },
      });
    }
    if (lastSampleRef.current) {
      void sendLocationSample({
        lat: lastSampleRef.current.lat,
        lng: lastSampleRef.current.lng,
        heading: lastSampleRef.current.heading,
        speed: lastSampleRef.current.speed,
        accuracy: lastSampleRef.current.accuracy,
        isPaused: false,
        bypassThrottle: true,
        forcePersist: true,
      });
    }
  }, [sendLocationSample]);

  const stopSharing = useCallback(async () => {
    userStoppedRef.current = true;
    setIsPaused(true);
    setIsSharing(false);
    setGpsStatus('paused');
    if (channelRef.current && channelSubscribedRef.current) {
      void channelRef.current.send({
        type: 'broadcast',
        event: 'paused',
        payload: { is_paused: true },
      });
    }
    if (lastSampleRef.current && reportId && accessToken && isActiveCase) {
      await sendLocationSample({
        lat: lastSampleRef.current.lat,
        lng: lastSampleRef.current.lng,
        heading: lastSampleRef.current.heading,
        speed: 0,
        accuracy: lastSampleRef.current.accuracy,
        isPaused: true,
        bypassThrottle: true,
        forcePersist: true,
      });
    }
  }, [accessToken, isActiveCase, reportId, sendLocationSample]);

  const markArrivedOnScene = useCallback(async () => {
    if (!lastSampleRef.current || !reportId || !accessToken || !isActiveCase) return;
    await sendLocationSample({
      lat: lastSampleRef.current.lat,
      lng: lastSampleRef.current.lng,
      heading: lastSampleRef.current.heading,
      speed: 0,
      accuracy: lastSampleRef.current.accuracy,
      isPaused: false,
      arrived: true,
      bypassThrottle: true,
      forcePersist: true,
    });
    setArrivedMarked(true);
  }, [accessToken, isActiveCase, reportId, sendLocationSample]);

  const pushSimulatedSample = useCallback(
    async (sample: {
      lat: number;
      lng: number;
      heading?: number | null;
      speed?: number | null;
      accuracy?: number | null;
      arrived?: boolean;
      isPaused?: boolean;
      transportMode?: TransportMode;
      forcePersist?: boolean;
    }) => {
      if (userStoppedRef.current && sample.isPaused !== true) {
        return;
      }
      if (sample.transportMode) {
        setTransportMode(sample.transportMode);
      }
      if (sample.arrived) {
        setArrivedMarked(true);
      }
      if (typeof sample.isPaused === 'boolean') {
        setIsPaused(sample.isPaused);
        setIsSharing(!sample.isPaused);
        setGpsStatus(sample.isPaused ? 'paused' : 'active');
      } else {
        setIsPaused(false);
        setIsSharing(true);
        setGpsStatus('active');
      }
      await sendLocationSample({
        lat: sample.lat,
        lng: sample.lng,
        heading: sample.heading ?? null,
        speed: sample.speed ?? null,
        accuracy: sample.accuracy ?? 8,
        isPaused: sample.isPaused ?? false,
        arrived: sample.arrived ?? false,
        transportMode: sample.transportMode,
        bypassThrottle: true,
        forcePersist: sample.forcePersist ?? true,
      });
    },
    [sendLocationSample, setTransportMode],
  );

  return {
    isSharing,
    isPaused,
    gpsStatus,
    wakeLockActive,
    isBackgrounded,
    transportMode,
    lastSentPosition,
    lastAccuracyMeters,
    lastError,
    arrivedMarked,
    setTransportMode,
    startSharing,
    stopSharing,
    markArrivedOnScene,
    pushSimulatedSample,
  };
}
