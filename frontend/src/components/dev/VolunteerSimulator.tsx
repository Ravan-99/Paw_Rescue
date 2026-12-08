import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pause, Play, Radio, RotateCcw, Square } from 'lucide-react';
import type { GeoPoint, TransportMode } from '../../lib/api';
import { computeBearingDegrees, fetchModeRoute, haversineMeters } from '../../lib/routing';
import { isSimulatorEnabled } from './simulatorConfig';

export type SimulatorPreset =
  | 'normal'
  | 'dropout'
  | 'offline'
  | 'deviation'
  | 'arrival';

interface VolunteerSimulatorProps {
  reportId: string;
  targetLocation: GeoPoint;
  transportMode: TransportMode;
  isActiveCase: boolean;
  onPushSample: (sample: {
    lat: number;
    lng: number;
    heading?: number | null;
    speed?: number | null;
    accuracy?: number | null;
    arrived?: boolean;
    isPaused?: boolean;
    transportMode?: TransportMode;
    forcePersist?: boolean;
  }) => Promise<void>;
}

function buildOffsetStart(target: GeoPoint, kmNorth = -0.016, kmEast = -0.018): GeoPoint {
  return {
    lat: Number((target.lat + kmNorth).toFixed(6)),
    lng: Number((target.lng + kmEast).toFixed(6)),
  };
}

function densifyWaypoints(
  points: GeoPoint[],
  targetMetersPerStep = 45,
): GeoPoint[] {
  if (points.length < 2) return points;
  const dense: GeoPoint[] = [points[0]];
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    const dist = haversineMeters(a, b);
    const segments = Math.max(1, Math.round(dist / targetMetersPerStep));
    for (let s = 1; s <= segments; s += 1) {
      const t = s / segments;
      dense.push({
        lat: a.lat + (b.lat - a.lat) * t,
        lng: a.lng + (b.lng - a.lng) * t,
      });
    }
  }
  return dense;
}

export function VolunteerSimulator({
  reportId,
  targetLocation,
  transportMode,
  isActiveCase,
  onPushSample,
}: VolunteerSimulatorProps) {
  const { t } = useTranslation();
  const [preset, setPreset] = useState<SimulatorPreset>('normal');
  const [speedKmh, setSpeedKmh] = useState<number>(30);
  const [accelMultiplier, setAccelMultiplier] = useState<1 | 2 | 5>(2);
  const [status, setStatus] = useState<'idle' | 'running' | 'paused' | 'dropping'>('idle');
  const [progressPct, setProgressPct] = useState<number>(0);

  const waypointsRef = useRef<GeoPoint[]>([]);
  const indexRef = useRef<number>(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const dropoutTicksRef = useRef<number>(0);

  const presetOptions = useMemo(
    () =>
      [
        { key: 'normal', label: t('simulator.presets.normal') },
        { key: 'dropout', label: t('simulator.presets.dropout') },
        { key: 'offline', label: t('simulator.presets.offline') },
        { key: 'deviation', label: t('simulator.presets.deviation') },
        { key: 'arrival', label: t('simulator.presets.arrival') },
      ] as const,
    [t],
  );

  const clearSimTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => clearSimTimer();
  }, [clearSimTimer]);

  const stopSimulation = useCallback(() => {
    clearSimTimer();
    indexRef.current = 0;
    dropoutTicksRef.current = 0;
    setStatus('idle');
    setProgressPct(0);
  }, [clearSimTimer]);

  useEffect(() => {
    if (!isActiveCase) {
      stopSimulation();
    }
  }, [isActiveCase, stopSimulation]);

  const prepareRoute = useCallback(
    async (chosenPreset: SimulatorPreset): Promise<GeoPoint[]> => {
      if (chosenPreset === 'arrival') {
        return [
          {
            lat: targetLocation.lat - 0.0004,
            lng: targetLocation.lng - 0.0004,
          },
          {
            lat: targetLocation.lat - 0.00008,
            lng: targetLocation.lng - 0.00008,
          },
        ];
      }

      const start = buildOffsetStart(targetLocation);
      const summary = await fetchModeRoute(start, targetLocation, transportMode);
      const basePoints =
        summary.points.length >= 2 ? summary.points : [start, targetLocation];

      if (chosenPreset === 'deviation' && basePoints.length >= 3) {
        const midIdx = Math.floor(basePoints.length / 2);
        const mid = basePoints[midIdx];
        const deviated = {
          lat: Number((mid.lat + 0.0022).toFixed(6)),
          lng: Number((mid.lng - 0.0022).toFixed(6)),
        };
        const mutated = [
          ...basePoints.slice(0, midIdx),
          deviated,
          ...basePoints.slice(midIdx + 1),
        ];
        return densifyWaypoints(mutated, 40);
      }

      return densifyWaypoints(basePoints, 45);
    },
    [targetLocation, transportMode],
  );

  const stepTick = useCallback(async () => {
    const pts = waypointsRef.current;
    if (pts.length === 0) return;

    if (
      (preset === 'dropout' || preset === 'offline') &&
      dropoutTicksRef.current > 0
    ) {
      dropoutTicksRef.current -= 1;
      setStatus('dropping');
      if (dropoutTicksRef.current === 0) {
        setStatus('running');
      } else {
        return;
      }
    }

    const idx = indexRef.current;
    const current = pts[idx];
    const next = pts[Math.min(idx + 1, pts.length - 1)];
    const heading =
      idx < pts.length - 1 ? computeBearingDegrees(current, next) : 0;
    const speedMs = Number(((speedKmh * 1000) / 3600).toFixed(1));
    const isLast = idx >= pts.length - 1;
    const midPoint = Math.floor(pts.length * 0.4);

    if ((preset === 'dropout' || preset === 'offline') && idx === midPoint) {
      dropoutTicksRef.current = preset === 'dropout' ? 14 : 6;
    }

    const effectiveSpeed = speedKmh * accelMultiplier;
    const advanceSteps = Math.max(1, Math.round(effectiveSpeed / 25));

    await onPushSample({
      lat: current.lat,
      lng: current.lng,
      heading,
      speed: isLast ? 0 : speedMs,
      accuracy: 6,
      arrived: isLast,
      isPaused: false,
      transportMode,
      forcePersist: isLast || idx === 0 || idx % 3 === 0,
    });

    const pct = Math.round(((idx + 1) / pts.length) * 100);
    setProgressPct(pct);

    if (isLast) {
      clearSimTimer();
      setStatus('idle');
      return;
    }

    indexRef.current = Math.min(pts.length - 1, idx + advanceSteps);
  }, [accelMultiplier, clearSimTimer, onPushSample, preset, speedKmh, transportMode]);

  const startSimulation = useCallback(async () => {
    if (!isActiveCase) return;
    clearSimTimer();
    const pts = await prepareRoute(preset);
    waypointsRef.current = pts;
    indexRef.current = 0;
    dropoutTicksRef.current = 0;
    setStatus('running');
    setProgressPct(2);
    void stepTick();
    timerRef.current = setInterval(() => {
      void stepTick();
    }, 1800);
  }, [clearSimTimer, isActiveCase, prepareRoute, preset, stepTick]);

  const togglePause = useCallback(() => {
    if (status === 'running' || status === 'dropping') {
      clearSimTimer();
      setStatus('paused');
    } else if (status === 'paused') {
      setStatus('running');
      timerRef.current = setInterval(() => {
        void stepTick();
      }, 1800);
    }
  }, [clearSimTimer, status, stepTick]);

  if (!isSimulatorEnabled()) {
    return null;
  }

  return (
    <section
      aria-label={t('simulator.title')}
      data-testid="volunteer-simulator"
      data-report-id={reportId}
      className="rounded-3xl border-2 border-dashed border-[#FFD60A] bg-[#FFFBEB] dark:bg-[#1A180D] p-4 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-full bg-[#FFD60A] px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-[#0F0F0F]">
            <Radio size={11} aria-hidden="true" />
            {t('simulator.badge')}
          </span>
          <h3 className="text-sm font-extrabold text-[#0F0F0F] dark:text-white">
            {t('simulator.title')}
          </h3>
        </div>
        <span className="text-xs font-semibold text-[#5C5C5C] dark:text-[#D4D4D4] tabular-nums">
          {status === 'running'
            ? t('simulator.running', { speed: accelMultiplier })
            : status === 'dropping'
              ? `${preset === 'dropout' ? 'GPS drop...' : 'Offline...'} (${progressPct}%)`
              : status === 'paused'
                ? `${t('simulator.pause')} (${progressPct}%)`
                : t('simulator.idle')}
        </span>
      </div>

      <p className="text-xs text-[#5C5C5C] dark:text-[#A3A3A3]">
        {t('simulator.subtitle')}
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <label className="text-xs font-semibold text-[#0F0F0F] dark:text-white space-y-1">
          <span>{t('simulator.presetLabel')}</span>
          <select
            value={preset}
            onChange={(e) => setPreset(e.target.value as SimulatorPreset)}
            className="w-full min-h-[40px] rounded-xl border border-[#E5E5E5] dark:border-[#3A3A3A] bg-white dark:bg-[#262626] px-3 text-xs font-semibold text-[#0F0F0F] dark:text-white"
          >
            {presetOptions.map((opt) => (
              <option key={opt.key} value={opt.key}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>

        <div className="text-xs font-semibold text-[#0F0F0F] dark:text-white space-y-1">
          <span>
            {t('simulator.speedLabel')}: {speedKmh} km/h ({accelMultiplier}x)
          </span>
          <div className="flex items-center gap-1.5">
            {[20, 35, 60].map((kmh) => (
              <button
                key={kmh}
                type="button"
                onClick={() => setSpeedKmh(kmh)}
                className={`min-h-[36px] flex-1 rounded-xl border text-xs font-bold cursor-pointer ${
                  speedKmh === kmh
                    ? 'bg-[#0F0F0F] text-white border-[#0F0F0F] dark:bg-[#FFD60A] dark:text-[#0F0F0F] dark:border-[#FFD60A]'
                    : 'bg-white dark:bg-[#262626] text-[#0F0F0F] dark:text-white border-[#E5E5E5] dark:border-[#3A3A3A]'
                }`}
              >
                {kmh}
              </button>
            ))}
            {([1, 2, 5] as const).map((mult) => (
              <button
                key={mult}
                type="button"
                onClick={() => setAccelMultiplier(mult)}
                className={`min-h-[36px] px-2.5 rounded-xl border text-xs font-bold cursor-pointer ${
                  accelMultiplier === mult
                    ? 'bg-[#FFD60A] text-[#0F0F0F] border-[#0F0F0F]'
                    : 'bg-white dark:bg-[#262626] text-[#5C5C5C] dark:text-[#D4D4D4] border-[#E5E5E5] dark:border-[#3A3A3A]'
                }`}
              >
                {mult}x
              </button>
            ))}
          </div>
        </div>
      </div>

      {progressPct > 0 && (
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E5E5E5] dark:bg-[#2E2E2E]">
          <div
            className="h-full bg-[#0F0F0F] dark:bg-[#FFD60A] transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void startSimulation()}
          disabled={!isActiveCase || status === 'running' || status === 'dropping'}
          data-testid="sim-start-btn"
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-[#0F0F0F] px-4 text-xs font-bold text-[#FFD60A] hover:bg-[#262626] disabled:opacity-45 cursor-pointer"
        >
          <Play size={13} aria-hidden="true" />
          {t('simulator.start')}
        </button>

        {(status === 'running' || status === 'paused' || status === 'dropping') && (
          <button
            type="button"
            onClick={togglePause}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-[#E5E5E5] dark:border-[#3A3A3A] bg-white dark:bg-[#262626] px-4 text-xs font-bold text-[#0F0F0F] dark:text-white cursor-pointer"
          >
            {status === 'paused' ? (
              <>
                <Play size={13} aria-hidden="true" />
                {t('simulator.start')}
              </>
            ) : (
              <>
                <Pause size={13} aria-hidden="true" />
                {t('simulator.pause')}
              </>
            )}
          </button>
        )}

        <button
          type="button"
          onClick={stopSimulation}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-[#E5E5E5] dark:border-[#3A3A3A] bg-white dark:bg-[#262626] px-3.5 text-xs font-semibold text-[#5C5C5C] dark:text-[#D4D4D4] cursor-pointer"
        >
          {status === 'idle' ? <RotateCcw size={13} aria-hidden="true" /> : <Square size={13} aria-hidden="true" />}
          {t('simulator.stop')}
        </button>
      </div>
    </section>
  );
}
