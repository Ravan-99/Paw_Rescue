import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { motion, useReducedMotion } from 'framer-motion';
import {
  AlertTriangle,
  ChevronLeft,
  Clock,
  Info,
  LocateFixed,
  MapPin,
  MoreVertical,
  Navigation,
  Radio,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { LeafletMap, type LeafletMapMarker } from '../components/LeafletMap';
import { SPRING_SNAPPY } from '../components/motion/motionPresets';
import {
  BottomSheet,
  Chip,
  EmptyState,
  PillButton,
  Skeleton,
  StatusTimeline,
} from '../components/ui';
import { useAuth } from '../context/useAuth';
import { DEMO_MOCK_CASES } from '../data/mockCases';
import { useRealtimeReports } from '../hooks/useRealtimeReports';
import { fetchRoadRoute, type RouteSummary } from '../lib/routing';
import {
  fetchPublicReports,
  type GeoPoint,
  type PublicReportSummary,
} from '../lib/api';

const STATUS_FILTERS = [
  'All',
  'Pending',
  'Accepted',
  'In Progress',
  'Rescued',
] as const;

type StatusFilter = (typeof STATUS_FILTERS)[number];

const STATUS_KEY_MAP: Record<StatusFilter, string> = {
  All: 'map.filters.all',
  Pending: 'map.filters.pending',
  Accepted: 'map.filters.accepted',
  'In Progress': 'map.filters.inProgress',
  Rescued: 'map.filters.rescued',
};

const DHAKA_ANCHOR: GeoPoint = { lat: 23.777, lng: 90.399 };

function formatWaitingTime(
  createdAt: string,
  t: (key: string, opts?: Record<string, unknown>) => string,
): string {
  const ts = Date.parse(createdAt);
  if (Number.isNaN(ts)) {
    return t('map.waitingMinutes', { count: 14 });
  }
  const diffMin = Math.max(1, Math.round((Date.now() - ts) / 60_000));
  if (diffMin < 60) {
    return t('map.waitingMinutes', { count: diffMin });
  }
  const hours = Math.round(diffMin / 60);
  return t('map.waitingHours', { count: hours });
}

function demoFallbackReports(filter: StatusFilter): PublicReportSummary[] {
  const mapped: PublicReportSummary[] = DEMO_MOCK_CASES.map((item) => ({
    id: item.id,
    species: item.species,
    condition: item.condition,
    description: item.title,
    coarse_location: { lat: item.coarseLat, lng: item.coarseLng },
    address_label: item.location,
    status: item.status,
    is_ai_suggestion: true,
    ai_confidence: item.aiConfidence,
    severity: item.priorityScore,
    created_at: new Date(
      Date.now() - item.waitingMinutes * 60_000,
    ).toISOString(),
  }));

  if (filter === 'All') {
    return mapped;
  }
  return mapped.filter((r) => r.status === filter);
}

export function MapPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { isVolunteerOrAbove, role } = useAuth();
  const isRescuer = role === 'volunteer' || role === 'organization';
  const prefersReducedMotion = useReducedMotion();

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('All');
  const [reports, setReports] = useState<PublicReportSummary[]>([]);
  const [total, setTotal] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [isDemoMode, setIsDemoMode] = useState<boolean>(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [listOpen, setListOpen] = useState<boolean>(false);
  const [userLocation, setUserLocation] = useState<GeoPoint | null>(null);
  const [centerOverride, setCenterOverride] = useState<GeoPoint | null>(null);
  const [routeSummary, setRouteSummary] = useState<RouteSummary | null>(null);

  const loadReports = useCallback(
    async (filter: StatusFilter) => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetchPublicReports(
          filter === 'All' ? undefined : filter,
          1,
          50,
        );
        const items = res.items ?? [];
        setReports(items);
        setTotal(res.total ?? items.length);
        setIsDemoMode(false);
        setSelectedId((prev) =>
          prev && items.some((i) => i.id === prev)
            ? prev
            : (items[0]?.id ?? null),
        );
      } catch (err) {
        const message =
          err instanceof Error ? err.message : t('map.loadErrorFallback');
        setError(message);
        const fallback = demoFallbackReports(filter);
        setReports(fallback);
        setTotal(fallback.length);
        setIsDemoMode(true);
        setSelectedId(fallback[0]?.id ?? null);
      } finally {
        setLoading(false);
      }
    },
    [t],
  );

  useEffect(() => {
    void loadReports(statusFilter);
  }, [loadReports, statusFilter]);

  const { isLive, isConfigured: isRealtimeConfigured } = useRealtimeReports({
    onReportChange: (payload) => {
      const updated = payload.new as { id?: string; status?: string } | null;
      if (updated?.id && typeof updated.status === 'string') {
        setReports((prev) =>
          prev.map((r) =>
            r.id === updated.id ? { ...r, status: updated.status! } : r,
          ),
        );
      }
      void loadReports(statusFilter);
    },
  });

  // Live GPS tracking (watchPosition) for Uber-style user dot & live routing
  useEffect(() => {
    if (
      typeof navigator === 'undefined' ||
      !navigator.geolocation ||
      typeof navigator.geolocation.watchPosition !== 'function'
    ) {
      return;
    }
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        setUserLocation({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        });
      },
      () => {
        // Silently keep Dhaka anchor fallback if GPS is denied
      },
      { enableHighAccuracy: true, maximumAge: 10_000, timeout: 10_000 },
    );
    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, []);

  const activeReport = useMemo(() => {
    if (reports.length === 0) return null;
    return reports.find((r) => r.id === selectedId) ?? reports[0];
  }, [reports, selectedId]);

  const routeOrigin = userLocation ?? DHAKA_ANCHOR;

  useEffect(() => {
    if (!activeReport) {
      setRouteSummary(null);
      return;
    }
    const controller = new AbortController();
    void fetchRoadRoute(
      routeOrigin,
      activeReport.coarse_location,
      controller.signal,
    ).then((res) => {
      if (!controller.signal.aborted) {
        setRouteSummary(res);
      }
    });
    return () => controller.abort();
  }, [activeReport, routeOrigin]);

  const markers: LeafletMapMarker[] = useMemo(
    () =>
      reports.map((report) => {
        const conditionLabel = t(`report.conditions.${report.condition}`, {
          defaultValue: report.condition,
        });
        const title = report.species
          ? `${conditionLabel} (${report.species})`
          : conditionLabel;
        const subtitle =
          report.address_label ||
          report.description ||
          `${report.coarse_location.lat.toFixed(3)}, ${report.coarse_location.lng.toFixed(3)}`;
        return {
          id: report.id,
          lat: report.coarse_location.lat,
          lng: report.coarse_location.lng,
          title,
          subtitle,
          status: report.status,
        };
      }),
    [reports, t],
  );

  const mapCenter = useMemo(() => {
    if (centerOverride) {
      return centerOverride;
    }
    if (activeReport) {
      return activeReport.coarse_location;
    }
    if (reports.length > 0) {
      return reports[0].coarse_location;
    }
    return DHAKA_ANCHOR;
  }, [centerOverride, activeReport, reports]);

  const routePoints: GeoPoint[] = useMemo(() => {
    if (routeSummary?.points?.length) {
      return routeSummary.points;
    }
    if (!activeReport) return [];
    const target = activeReport.coarse_location;
    const mid: GeoPoint = {
      lat: (routeOrigin.lat + target.lat) / 2 + 0.004,
      lng: (routeOrigin.lng + target.lng) / 2 - 0.003,
    };
    return [routeOrigin, mid, target];
  }, [routeSummary, activeReport, routeOrigin]);

  const isLiveTrackingCase =
    activeReport?.status === 'Accepted' ||
    activeReport?.status === 'In Progress';

  return (
    <div className="relative w-full h-[calc(100vh-4rem)] min-h-[620px] bg-[#0F0F0F] overflow-hidden flex flex-col justify-between">
      {/* Full-bleed Dark Map */}
      <div className="absolute inset-0">
        <LeafletMap
          variant="dark"
          center={mapCenter}
          zoom={13}
          markers={markers}
          activeMarkerId={activeReport?.id ?? null}
          routePoints={routePoints}
          userLocation={userLocation}
          liveBeacon={
            isVolunteerOrAbove && isLiveTrackingCase && userLocation
              ? { ...userLocation, label: t('map.liveTrackingActive') }
              : null
          }
          onMarkerClick={(id) => {
            setCenterOverride(null);
            setSelectedId(id);
          }}
          ariaLabel={t('map.mapAriaLabel')}
          height="100%"
          className="!m-0 h-full [&_.leaflet-map-container]:!h-full [&_.leaflet-map-container]:!rounded-none [&_.leaflet-map-container]:!border-0"
        />
      </div>

      {/* Minimal Top Floating Bar (matches Triply reference — zero map obstruction) */}
      <span className="sr-only">{t('map.privacyNotice')}</span>
      <div className="relative z-10 pointer-events-none px-4 pt-3 sm:px-6 sm:pt-5 max-w-6xl w-full mx-auto space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 pointer-events-auto">
            <Link
              to="/home"
              aria-label={t('map.backLabel')}
              className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-[#1C1C1C]/90 backdrop-blur-md border border-white/15 text-white hover:bg-[#262626] transition-colors shadow-lg"
            >
              <ChevronLeft size={19} strokeWidth={2.2} />
            </Link>

            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#1C1C1C]/90 backdrop-blur-md border border-white/15 text-[11px] font-semibold text-white shadow-lg">
              <ShieldCheck size={13} className="text-[#FFD60A]" aria-hidden="true" />
              {isVolunteerOrAbove ? t('map.exactPinTag') : t('map.coarseAreaTag')}
            </span>

            {isDemoMode && (
              <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-[#FEF3C7] text-[#92400E] text-[11px] font-bold shadow-lg">
                {t('map.demoBadge')}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 pointer-events-auto">
            <span
              role="status"
              aria-label={
                isLive
                  ? t('map.realtimeLive')
                  : isRealtimeConfigured
                    ? t('map.realtimeConnecting')
                    : t('map.realtimeOffline')
              }
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#1C1C1C]/90 backdrop-blur-md border border-white/15 text-[11px] font-semibold text-white shadow-lg"
            >
              <Radio
                size={12}
                className={isLive ? 'text-[#16A34A]' : 'text-[#FFD60A]'}
                aria-hidden="true"
              />
              {isLive
                ? t('map.realtimeLive')
                : isRealtimeConfigured
                  ? t('map.realtimeConnecting')
                  : t('map.realtimeOffline')}
            </span>

            <button
              type="button"
              onClick={() => setCenterOverride(userLocation ?? DHAKA_ANCHOR)}
              aria-label={t('map.locateMe')}
              title={t('map.locateMe')}
              className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-[#1C1C1C]/90 backdrop-blur-md border border-white/15 text-white hover:bg-[#262626] transition-colors shadow-lg cursor-pointer"
            >
              <LocateFixed
                size={16}
                className={userLocation ? 'text-[#3B82F6]' : 'text-white'}
                aria-hidden="true"
              />
            </button>

            <button
              type="button"
              onClick={() => void loadReports(statusFilter)}
              disabled={loading}
              aria-label={t('map.refresh')}
              className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-[#1C1C1C]/90 backdrop-blur-md border border-white/15 text-white hover:bg-[#262626] transition-colors shadow-lg cursor-pointer"
            >
              <RefreshCw
                size={16}
                className={loading ? 'animate-spin' : undefined}
                aria-hidden="true"
              />
            </button>
          </div>
        </div>

        {/* Clean single-row filter pills with NO visible scrollbar */}
        <div
          role="group"
          aria-label={t('map.filterGroupLabel')}
          className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pointer-events-auto"
        >
          {STATUS_FILTERS.map((filter) => (
            <Chip
              key={filter}
              active={statusFilter === filter}
              onClick={() => setStatusFilter(filter)}
              className="!min-h-[34px] !px-3 !py-1 !text-xs shadow-md"
            >
              {t(STATUS_KEY_MAP[filter])}
            </Chip>
          ))}
        </div>
      </div>

      {/* Triply-Style Floating White Bottom Sheet / Side Card */}
      <motion.section
        aria-label={t('map.listHeading')}
        initial={prefersReducedMotion ? undefined : { y: 36, opacity: 0 }}
        animate={prefersReducedMotion ? undefined : { y: 0, opacity: 1 }}
        transition={SPRING_SNAPPY}
        className="relative md:absolute z-20 mx-3 mb-3 mt-auto md:mt-0 md:mx-0 md:left-6 md:bottom-6 md:w-[410px] rounded-[28px] bg-white dark:bg-[#1C1C1C] text-[#0F0F0F] dark:text-white p-4 sm:p-5 shadow-[0_20px_50px_rgba(0,0,0,0.45)] border border-[#E5E5E5] dark:border-[#2E2E2E]"
      >
        {loading ? (
          <div className="space-y-4" role="status" aria-label={t('map.loading')}>
            <div className="flex justify-between">
              <Skeleton className="h-8 w-36 rounded-full" />
              <Skeleton className="h-8 w-8 rounded-full" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Skeleton className="h-16 rounded-2xl" />
              <Skeleton className="h-16 rounded-2xl" />
              <Skeleton className="h-16 rounded-2xl" />
              <Skeleton className="h-16 rounded-2xl" />
            </div>
            <Skeleton className="h-[52px] w-full rounded-full" />
          </div>
        ) : !activeReport ? (
          <EmptyState
            title={t('map.emptyList')}
            description={t('map.privacyNotice')}
            className="!border-0 !p-4"
            action={
              <PillButton
                variant="yellow"
                onClick={() => setStatusFilter('All')}
              >
                {t('map.filters.all')}
              </PillButton>
            }
          />
        ) : (
          <div className="space-y-4">
            {/* Header pill + AI suggestion + List drawer button */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#FFD60A] text-[#0F0F0F] text-xs font-extrabold">
                  <span
                    className="w-2 h-2 rounded-full bg-[#DC2626]"
                    aria-hidden="true"
                  />
                  {activeReport.status}
                  {activeReport.species ? ` · ${activeReport.species}` : ''}
                </span>

                {isLiveTrackingCase && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                    {t('map.liveTrackingActive')}
                  </span>
                )}

                {activeReport.is_ai_suggestion && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#F4F4F4] dark:bg-[#262626] text-[11px] font-semibold text-[#5C5C5C] dark:text-[#A3A3A3]">
                    <Sparkles size={11} aria-hidden="true" />
                    {t('report.aiBadge')}
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={() => setListOpen(true)}
                aria-label={t('map.openList')}
                className="inline-flex items-center justify-center w-10 h-10 rounded-full hover:bg-[#F4F4F4] dark:hover:bg-[#262626] text-[#5C5C5C] dark:text-[#A3A3A3] cursor-pointer"
              >
                <MoreVertical size={18} strokeWidth={2} />
              </button>
            </div>

            {/* 2x2 Grey Tile Grid (exact match to Triply reference) */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-2xl bg-[#F4F4F4] dark:bg-[#262626] p-3 flex items-start gap-2.5">
                <MapPin
                  size={16}
                  className="text-[#0F0F0F] dark:text-[#FFD60A] shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-[#5C5C5C] dark:text-[#A3A3A3]">
                    {t('map.locationTile')}
                  </p>
                  <p className="text-xs font-bold text-[#0F0F0F] dark:text-white truncate">
                    {activeReport.address_label ||
                      `${activeReport.coarse_location.lat.toFixed(3)}, ${activeReport.coarse_location.lng.toFixed(3)}`}
                  </p>
                </div>
              </div>

              <div className="rounded-2xl bg-[#F4F4F4] dark:bg-[#262626] p-3 flex items-start gap-2.5">
                <Navigation
                  size={16}
                  className="text-[#0F0F0F] dark:text-[#FFD60A] shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-[#5C5C5C] dark:text-[#A3A3A3]">
                    {t('map.distanceTile')}
                  </p>
                  <p className="text-xs font-bold text-[#0F0F0F] dark:text-white truncate">
                    {routeSummary
                      ? t('map.etaValue', {
                          min: routeSummary.durationMin,
                          km: routeSummary.distanceKm,
                        })
                      : `${activeReport.coarse_location.lat.toFixed(3)}, ${activeReport.coarse_location.lng.toFixed(3)}`}
                  </p>
                </div>
              </div>

              <div className="rounded-2xl bg-[#F4F4F4] dark:bg-[#262626] p-3 flex items-start gap-2.5">
                <Clock
                  size={16}
                  className="text-[#0F0F0F] dark:text-[#FFD60A] shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-[#5C5C5C] dark:text-[#A3A3A3]">
                    {t('map.waitingTile')}
                  </p>
                  <p className="text-xs font-bold text-[#0F0F0F] dark:text-white">
                    {formatWaitingTime(activeReport.created_at, t)}
                  </p>
                </div>
              </div>

              <div className="rounded-2xl bg-[#F4F4F4] dark:bg-[#262626] p-3 flex items-start gap-2.5">
                <AlertTriangle
                  size={16}
                  className="text-[#DC2626] shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-[#5C5C5C] dark:text-[#A3A3A3]">
                    {t('map.conditionTile')}
                  </p>
                  <p className="text-xs font-bold text-[#0F0F0F] dark:text-white truncate">
                    {t(`report.conditions.${activeReport.condition}`, {
                      defaultValue: activeReport.condition,
                    })}
                  </p>
                </div>
              </div>
            </div>

            {activeReport.description && (
              <p className="text-xs text-[#5C5C5C] dark:text-[#A3A3A3] px-1">
                {activeReport.description}
              </p>
            )}

            {/* Full-width Black Pill CTA */}
            <PillButton
              variant="black"
              size="lg"
              fullWidth
              onClick={() =>
                navigate(
                  isVolunteerOrAbove
                    ? `/cases/${activeReport.id}`
                    : `/track/${activeReport.id}`,
                )
              }
            >
              {isRescuer ? t('map.startRescue') : t('map.trackCase')}
            </PillButton>

            {/* Footer Timeline + Triply-style bottom privacy note */}
            <div className="pt-2 border-t border-[#E5E5E5] dark:border-[#2E2E2E] space-y-2">
              <StatusTimeline
                currentStatus={activeReport.status}
                orientation="horizontal"
              />
              <p className="flex items-center gap-1.5 text-[11px] text-[#5C5C5C] dark:text-[#A3A3A3]">
                <Info size={13} className="shrink-0" aria-hidden="true" />
                <span>
                  {t('map.privacyNotice')}
                  {isDemoMode && error ? ` (${t('map.demoModeNotice')})` : ''}
                </span>
              </p>
            </div>
          </div>
        )}
      </motion.section>

      {/* All Public Reports List Drawer */}
      <BottomSheet
        open={listOpen}
        onClose={() => setListOpen(false)}
        title={`${t('map.listHeading')} (${total})`}
      >
        <ul className="space-y-3" aria-label={t('map.listAriaLabel')}>
          {reports.map((report) => (
            <li key={report.id}>
              <button
                type="button"
                onClick={() => {
                  setSelectedId(report.id);
                  setListOpen(false);
                }}
                className={`w-full text-left rounded-2xl p-4 border transition-colors cursor-pointer ${
                  report.id === activeReport?.id
                    ? 'bg-[#FFF7CC] border-[#FFD60A] dark:bg-[#262626] dark:border-[#FFD60A]'
                    : 'bg-[#F4F4F4] border-transparent hover:border-[#E5E5E5] dark:bg-[#262626] dark:hover:border-[#3A3A3A]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <strong className="text-sm text-[#0F0F0F] dark:text-white">
                    {t(`report.conditions.${report.condition}`, {
                      defaultValue: report.condition,
                    })}
                    {report.species ? ` — ${report.species}` : ''}
                  </strong>
                  <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-[#0F0F0F] text-white dark:bg-[#FFD60A] dark:text-[#0F0F0F]">
                    {report.status}
                  </span>
                </div>
                {report.description && (
                  <p className="text-xs text-[#5C5C5C] dark:text-[#A3A3A3] mb-1">
                    {report.description}
                  </p>
                )}
                <p className="text-[11px] text-[#5C5C5C] dark:text-[#A3A3A3]">
                  {report.address_label ? `${report.address_label} · ` : ''}
                  {t('map.coarseCoords', {
                    lat: report.coarse_location.lat.toFixed(3),
                    lng: report.coarse_location.lng.toFixed(3),
                  })}
                </p>
              </button>
            </li>
          ))}
        </ul>
      </BottomSheet>
    </div>
  );
}
