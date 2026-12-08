import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  ArrowLeft,
  Bike,
  Car,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  Crosshair,
  Footprints,
  Heart,
  MapPin,
  Radio,
  RefreshCw,
  Share2,
  ShieldCheck,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { LeafletMap } from '../components/LeafletMap';
import {
  PillButton,
  SeverityChip,
  Skeleton,
  StatusTimeline,
  type StatusTimelineStep,
} from '../components/ui';
import type { SeverityLevel } from '../design/tokens';
import { useAuth } from '../context/useAuth';
import { useCaseLiveTracking } from '../hooks/useCaseLiveTracking';
import { useRealtimeReports } from '../hooks/useRealtimeReports';
import { useUiStore } from '../stores/uiStore';
import {
  fetchReportById,
  type PublicReportSummary,
  type TransportMode,
  type VolunteerReportDetail,
} from '../lib/api';

type SheetSnap = 'peek' | 'half' | 'full';

function getSeverityLevel(value: number | null | undefined): SeverityLevel {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'moderate';
  if (value >= 0.85) return 'critical';
  if (value >= 0.65) return 'high';
  if (value >= 0.35) return 'moderate';
  return 'low';
}

function getTransportIcon(mode: TransportMode | undefined) {
  switch (mode) {
    case 'walking':
      return Footprints;
    case 'car':
      return Car;
    case 'bike':
    case 'rickshaw':
    default:
      return Bike;
  }
}

function formatEtaFromMinutes(minutes: number | null | undefined, isBangla: boolean): string {
  if (typeof minutes !== 'number' || !Number.isFinite(minutes)) return '...';
  const mins = Math.max(1, Math.round(minutes));
  return isBangla ? `${mins} মি.` : `${mins} min`;
}

function formatElapsedTime(createdIso: string, nowMs: number, isBangla: boolean): string {
  const created = Date.parse(createdIso);
  if (Number.isNaN(created)) return isBangla ? '১ মি.' : '1m';
  const mins = Math.max(1, Math.floor((nowMs - created) / 60000));
  if (mins < 60) return isBangla ? `${mins} মি.` : `${mins}m`;
  const hrs = Math.floor(mins / 60);
  return isBangla ? `${hrs} ঘ.` : `${hrs}h`;
}

export function TrackReportPage() {
  const { id } = useParams<{ id: string }>();
  const { t, i18n } = useTranslation();
  const { session } = useAuth();
  const theme = useUiStore((s) => s.theme);
  const isBangla = i18n.language.startsWith('bn');

  const [report, setReport] = useState<PublicReportSummary | VolunteerReportDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sheetSnap, setSheetSnap] = useState<SheetSnap>('half');
  const [autoFollow, setAutoFollow] = useState(true);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [copiedShare, setCopiedShare] = useState(false);
  const [showProblemBox, setShowProblemBox] = useState(false);
  const [problemNote, setProblemNote] = useState('');
  const [problemSent, setProblemSent] = useState(false);
  const [thankSent, setThankSent] = useState(false);

  const loadReport = useCallback(
    async (silent = false) => {
      if (!id) {
        setErrorMsg(t('track.notFound'));
        setLoading(false);
        return;
      }
      if (!silent) {
        setLoading(true);
      }
      setErrorMsg(null);
      try {
        const data = await fetchReportById(id, session?.access_token);
        setReport(data);
      } catch (err) {
        if (!silent) {
          setErrorMsg(
            err instanceof Error && err.message ? err.message : t('track.notFound'),
          );
        }
      } finally {
        if (!silent) {
          setLoading(false);
        }
      }
    },
    [id, session?.access_token, t],
  );

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);

  const targetPoint = useMemo(() => {
    if (!report) return null;
    if ('exact_location' in report && report.exact_location) {
      return report.exact_location;
    }
    return report.coarse_location;
  }, [report]);

  const {
    liveState,
    liveLocation,
    animatedPosition,
    assignedVolunteer,
    route,
    arrivalStage,
    staleness,
    connectionState,
    isOnline,
    resync,
  } = useCaseLiveTracking({
    reportId: id,
    accessToken: session?.access_token,
    reportStatus: report?.status,
    targetLocation: targetPoint,
    enabled: Boolean(id),
  });

  const { isLive: reportsRealtimeLive } = useRealtimeReports({
    onReportChange: (event) => {
      if (event.new && 'id' in event.new && event.new.id === id) {
        void loadReport(true);
        void resync();
      }
    },
  });

  const effectiveStatus = useMemo(() => {
    const rStatus = report?.status ?? 'Pending';
    const lStatus = liveState?.status;
    if (rStatus === 'Rescued' || rStatus === 'Cancelled' || rStatus === 'Pending') {
      return rStatus;
    }
    return lStatus ?? rStatus;
  }, [liveState?.status, report?.status]);
  const isPending = effectiveStatus === 'Pending';
  const isRescued = effectiveStatus === 'Rescued';
  const isCancelled = effectiveStatus === 'Cancelled';
  const isActive = effectiveStatus === 'Accepted' || effectiveStatus === 'In Progress';

  const volunteerName =
    assignedVolunteer?.first_name || t('track.volunteerFallbackName');

  const headline = useMemo(() => {
    if (isRescued) return t('track.headline.rescued');
    if (isCancelled) return t('track.headline.cancelled');
    if (isPending) return t('track.searchingHeadline');
    if (liveLocation?.is_paused) return t('track.headline.paused');

    if (arrivalStage === 'arrived') {
      return t('track.headline.arrived', { name: volunteerName });
    }
    if (arrivalStage === 'arriving') {
      return t('track.headline.arriving', { name: volunteerName });
    }
    if (arrivalStage === 'in_progress') {
      return t('track.headline.inProgress', { name: volunteerName });
    }
    if (route && typeof route.durationMin === 'number') {
      const eta = formatEtaFromMinutes(route.durationMin, isBangla);
      return t('track.headline.onTheWay', { name: volunteerName, eta });
    }
    return t('track.headline.accepted', { name: volunteerName });
  }, [
    arrivalStage,
    isBangla,
    isCancelled,
    isPending,
    isRescued,
    liveLocation?.is_paused,
    route,
    t,
    volunteerName,
  ]);

  const steps: StatusTimelineStep[] = useMemo(
    () => [
      { status: 'Pending', label: t('track.steps.pending') },
      { status: 'Accepted', label: t('track.steps.accepted') },
      { status: 'on_the_way', label: t('track.steps.onTheWay') },
      { status: 'arrived', label: t('track.steps.arrived') },
      { status: 'In Progress', label: t('track.steps.inProgress') },
      { status: 'Rescued', label: t('track.steps.rescued') },
    ],
    [t],
  );

  const timelineStage = useMemo(() => {
    if (isRescued) return 'Rescued';
    if (effectiveStatus === 'In Progress') return 'In Progress';
    if (arrivalStage === 'arrived') return 'arrived';
    if (arrivalStage === 'on_the_way' || arrivalStage === 'arriving') return 'on_the_way';
    if (effectiveStatus === 'Accepted') return 'Accepted';
    return 'Pending';
  }, [arrivalStage, effectiveStatus, isRescued]);

  const handleShareLink = async () => {
    const shareUrl = typeof window !== 'undefined' ? window.location.href : '';
    if (!shareUrl) return;
    try {
      if (navigator.share) {
        await navigator.share({
          title: t('track.title'),
          url: shareUrl,
        });
        setCopiedShare(true);
        setTimeout(() => setCopiedShare(false), 2500);
        return;
      }
      await navigator.clipboard.writeText(shareUrl);
      setCopiedShare(true);
      setTimeout(() => setCopiedShare(false), 2500);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleProblemSubmit = () => {
    if (!problemNote.trim()) return;
    setProblemSent(true);
    setProblemNote('');
    setShowProblemBox(false);
  };

  const mapCenter = liveState?.exact_location ?? report?.coarse_location ?? {
    lat: 23.8103,
    lng: 90.4125,
  };

  const fitBoundsPoints = useMemo(() => {
    if (!isActive || !animatedPosition || !targetPoint) return null;
    return [
      { lat: animatedPosition.lat, lng: animatedPosition.lng },
      targetPoint,
    ];
  }, [animatedPosition, isActive, targetPoint]);

  const mapPaddingBottom = sheetSnap === 'full' ? 360 : sheetSnap === 'half' ? 240 : 120;

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-8 space-y-4">
        <Skeleton className="h-8 w-44 rounded-full" />
        <Skeleton className="h-[420px] w-full rounded-[32px]" />
        <Skeleton className="h-44 w-full rounded-[32px]" />
      </div>
    );
  }

  if (errorMsg || !report) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-10 space-y-4">
        <Link
          to="/my-reports"
          className="inline-flex min-h-[44px] items-center gap-2 text-sm font-semibold text-[#5C5C5C] hover:text-[#0F0F0F] dark:text-[#A3A3A3] dark:hover:text-white"
        >
          <ArrowLeft size={16} aria-hidden="true" />
          {t('track.backToReports')}
        </Link>
        <div
          role="alert"
          className="rounded-[28px] border border-[#FECACA] bg-[#FEF2F2] dark:bg-[#2A1215] dark:border-[#7F1D1D] p-6 space-y-3"
        >
          <p className="text-base font-bold text-[#991B1B] dark:text-[#FCA5A5]">
            {errorMsg || t('track.notFound')}
          </p>
          <PillButton variant="black" onClick={() => void loadReport()}>
            <RefreshCw size={14} aria-hidden="true" />
            {t('track.retry')}
          </PillButton>
        </div>
      </div>
    );
  }

  const aiBriefText = isBangla
    ? report.condition_summary_bn || report.condition_summary_en
    : report.condition_summary_en || report.condition_summary_bn;
  const TransportIcon = getTransportIcon(animatedPosition?.transportMode ?? liveLocation?.transport_mode);
  const elapsedWait = formatElapsedTime(report.created_at, nowMs, isBangla);
  const radiusKm =
    'alert_radius_km' in report && typeof report.alert_radius_km === 'number'
      ? report.alert_radius_km
      : 5;
  const waitedMinutes = Math.max(
    0,
    Math.floor((nowMs - Date.parse(report.created_at || new Date().toISOString())) / 60000),
  );

  const sheetHeightClass =
    sheetSnap === 'full'
      ? 'max-h-[62dvh] md:max-h-[76dvh]'
      : sheetSnap === 'half'
        ? 'max-h-[42dvh] md:max-h-[64dvh]'
        : 'max-h-[140px] overflow-hidden';

  return (
    <div className="relative w-full min-h-[calc(100dvh-4.5rem)] overflow-hidden bg-[#F4F4F4] dark:bg-[#0F0F0F]">
      {/* Full-bleed Uber-style tracking map */}
      <div className="absolute inset-0 z-0">
        <LeafletMap
          variant={theme}
          center={mapCenter}
          zoom={isPending ? 14 : 15}
          height="calc(100dvh - 4.5rem)"
          className="!m-0"
          ariaLabel={t('track.title')}
          radarCenter={isPending ? report.coarse_location : null}
          radarRadiusMeters={400}
          fitBoundsPoints={fitBoundsPoints}
          fitPaddingTop={88}
          fitPaddingBottom={mapPaddingBottom}
          autoFollow={autoFollow}
          onUserPan={() => setAutoFollow(false)}
          routePoints={isActive && route?.points ? route.points : []}
          routeIsApprox={Boolean(route?.isApprox)}
          liveBeacon={
            isActive && animatedPosition
              ? {
                  lat: animatedPosition.lat,
                  lng: animatedPosition.lng,
                  heading: animatedPosition.heading,
                  label: volunteerName,
                  isStale: staleness.isStale,
                  isPaused: animatedPosition.isPaused,
                }
              : null
          }
          markers={[
            {
              id: report.id,
              lat: (targetPoint ?? report.coarse_location).lat,
              lng: (targetPoint ?? report.coarse_location).lng,
              title: report.species || t('report.aiUnknown'),
              subtitle: report.address_label ?? t(`report.conditions.${report.condition}`),
              status: effectiveStatus,
              severity: report.severity,
              species: report.species,
              isCoarse: !liveState?.exact_location,
              coarseRadiusMeters: 350,
            },
          ]}
          activeMarkerId={report.id}
        />
      </div>

      {/* Floating top navigation & connection status bar */}
      <div className="pointer-events-none relative z-20 mx-auto max-w-6xl px-3 pt-3 sm:px-6 flex flex-wrap items-center justify-between gap-2">
        <Link
          to="/my-reports"
          className="pointer-events-auto inline-flex min-h-[44px] items-center gap-2 rounded-full bg-white/95 dark:bg-[#1C1C1C]/95 backdrop-blur-md border border-[#E5E5E5] dark:border-[#2E2E2E] px-4 text-xs font-bold text-[#0F0F0F] dark:text-white shadow-md hover:bg-[#F4F4F4]"
        >
          <ArrowLeft size={15} aria-hidden="true" />
          <span>{t('track.backToReports')}</span>
        </Link>

        <div className="pointer-events-auto flex items-center gap-2">
          {!autoFollow && isActive && (
            <button
              type="button"
              onClick={() => setAutoFollow(true)}
              data-testid="recenter-btn"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#0F0F0F] px-3.5 text-xs font-bold text-[#FFD60A] shadow-md hover:bg-[#262626] cursor-pointer"
            >
              <Crosshair size={14} aria-hidden="true" />
              {t('track.recenter')}
            </button>
          )}

          <div
            role="status"
            data-testid="tracking-connection-badge"
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full bg-white/95 dark:bg-[#1C1C1C]/95 backdrop-blur-md border border-[#E5E5E5] dark:border-[#2E2E2E] px-3.5 text-xs font-semibold text-[#0F0F0F] dark:text-white shadow-md"
          >
            {!isOnline || connectionState === 'offline' ? (
              <>
                <WifiOff size={13} className="text-[#DC2626]" aria-hidden="true" />
                <span>{t('track.liveOffline')}</span>
              </>
            ) : connectionState === 'connected' || reportsRealtimeLive ? (
              <>
                <Wifi size={13} className="text-[#16A34A]" aria-hidden="true" />
                <span>{t('track.liveConnected')}</span>
              </>
            ) : (
              <>
                <Radio size={13} className="text-[#F59E0B] animate-pulse" aria-hidden="true" />
                <span>{t('track.liveReconnecting')}</span>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Floating alerts for staleness or paused location */}
      {(staleness.isStale || liveLocation?.is_paused) && isActive && (
        <div className="pointer-events-none relative z-20 mx-auto max-w-md px-3 mt-2">
          <div
            role="status"
            data-testid="tracking-staleness-banner"
            className="pointer-events-auto flex items-center justify-center gap-2 rounded-2xl bg-[#0F0F0F]/92 px-4 py-2.5 text-xs font-bold text-[#FFD60A] shadow-lg backdrop-blur-md"
          >
            <AlertTriangle size={14} aria-hidden="true" />
            <span>
              {liveLocation?.is_paused
                ? t('track.headline.paused')
                : t('track.lastSeenStale', {
                    time:
                      staleness.secondsAgo !== null
                        ? `${Math.max(1, Math.round(staleness.secondsAgo / 60))}m`
                        : '1m',
                  })}
            </span>
          </div>
        </div>
      )}

      {/* Draggable / snap bottom sheet (Uber tracking card, sits cleanly above mobile bottom nav) */}
      <section
        aria-label={t('track.statusHeading')}
        className={`fixed inset-x-2.5 bottom-[86px] md:inset-x-auto md:left-6 md:bottom-5 md:w-[440px] z-30 rounded-[28px] md:rounded-[32px] bg-white/98 dark:bg-[#1C1C1C]/98 backdrop-blur-xl border border-[#E5E5E5] dark:border-[#2E2E2E] shadow-[0_-16px_44px_rgba(15,15,15,0.22)] transition-all duration-300 ${sheetHeightClass} overflow-y-auto`}
      >
        {/* Drag handle & snap switcher */}
        <div className="sticky top-0 z-10 bg-white/95 dark:bg-[#1C1C1C]/95 backdrop-blur-md px-5 pt-3 pb-2 border-b border-[#F4F4F4] dark:border-[#262626]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5" aria-hidden="true">
              <span className="h-1.5 w-10 rounded-full bg-[#D4D4D4] dark:bg-[#404040]" />
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setSheetSnap(sheetSnap === 'peek' ? 'half' : 'peek')}
                aria-label={sheetSnap === 'peek' ? t('track.sheetHalf') : t('track.sheetPeek')}
                className="inline-flex min-h-[34px] items-center gap-1 rounded-full bg-[#F4F4F4] dark:bg-[#262626] px-2.5 text-[11px] font-bold text-[#0F0F0F] dark:text-white cursor-pointer"
              >
                {sheetSnap === 'peek' ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                <span>{sheetSnap === 'peek' ? t('track.sheetHalf') : t('track.sheetPeek')}</span>
              </button>
              <button
                type="button"
                onClick={() => setSheetSnap(sheetSnap === 'full' ? 'half' : 'full')}
                aria-label={sheetSnap === 'full' ? t('track.sheetHalf') : t('track.sheetFull')}
                className="inline-flex min-h-[34px] items-center gap-1 rounded-full bg-[#F4F4F4] dark:bg-[#262626] px-2.5 text-[11px] font-bold text-[#0F0F0F] dark:text-white cursor-pointer"
              >
                {sheetSnap === 'full' ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
                <span>{sheetSnap === 'full' ? t('track.sheetHalf') : t('track.sheetFull')}</span>
              </button>
            </div>
          </div>

          {/* Hero headline + ETA pill */}
          <div className="mt-2 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-[11px] font-bold uppercase tracking-wider text-[#5C5C5C] dark:text-[#A3A3A3]">
                {t('track.title')} · {report.species || t('report.aiUnknown')} ·{' '}
                {t(`report.conditions.${report.condition}`, { defaultValue: report.condition })}
              </h2>
              <h1
                data-testid="track-headline"
                className="heading-display text-lg sm:text-xl text-[#0F0F0F] dark:text-white leading-snug"
              >
                {headline}
              </h1>
            </div>

            {isActive && route ? (
              <div
                data-testid="track-eta-pill"
                className="shrink-0 rounded-2xl bg-[#FFD60A] px-3 py-1.5 text-center text-[#0F0F0F] shadow-sm"
              >
                <p className="text-sm font-black tabular-nums leading-tight">
                  {formatEtaFromMinutes(route.durationMin, isBangla)}
                </p>
                <p className="text-[10px] font-bold tabular-nums opacity-85">
                  {route.distanceKm.toFixed(1)} km
                  {route.isApprox ? ` (${t('track.approxTag')})` : ''}
                </p>
              </div>
            ) : (
              <SeverityChip severity={getSeverityLevel(report.severity)} />
            )}
          </div>
        </div>

        <div className="px-5 py-4 space-y-4">
          {/* 6-step Progress Timeline */}
          {!isCancelled && (
            <StatusTimeline
              orientation="horizontal"
              currentStatus={timelineStage}
              steps={steps}
            />
          )}

          {/* Before acceptance radar summary */}
          {isPending && (
            <div
              data-testid="pending-radar-card"
              className="rounded-2xl border border-[#FFD60A]/60 bg-[#FFFBEB] dark:bg-[#24200C] p-3.5 space-y-1.5"
            >
              <div className="flex items-center gap-2 text-xs font-bold text-[#0F0F0F] dark:text-[#FFD60A]">
                <Compass size={15} className="animate-spin" aria-hidden="true" />
                <span>
                  {t('track.searchingSub', { radius: radiusKm, elapsed: elapsedWait })}
                </span>
              </div>
              <p className="text-xs text-[#5C5C5C] dark:text-[#D4D4D4]">
                {t('track.notifiedCount', { count: Math.max(3, Math.min(18, Math.round(radiusKm * 1.6))) })}
              </p>
              {(waitedMinutes >= 5 || Boolean(report.escalated_at)) && (
                <p className="text-[11px] font-semibold text-[#B45309] dark:text-[#FCD34D]">
                  {t('track.wideningRadius')}
                </p>
              )}
            </div>
          )}

          {/* Assigned Volunteer card (Accepted / In Progress / Rescued) */}
          {!isPending && (
            <div
              data-testid="assigned-volunteer-card"
              className="flex items-center justify-between gap-3 rounded-2xl border border-[#E5E5E5] dark:border-[#2E2E2E] bg-[#F9F9F9] dark:bg-[#242424] p-3.5"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-full bg-[#FFD60A] text-[#0F0F0F] flex items-center justify-center font-black text-base shrink-0">
                  {volunteerName.slice(0, 1).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <p className="text-sm font-extrabold text-[#0F0F0F] dark:text-white truncate">
                      {volunteerName}
                    </p>
                    {assignedVolunteer?.is_verified === true && (
                      <ShieldCheck
                        size={15}
                        className="text-[#0F766E] dark:text-[#5EEAD4] shrink-0"
                        aria-label={t('track.verifiedVolunteer')}
                      />
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 text-xs text-[#5C5C5C] dark:text-[#A3A3A3]">
                    <TransportIcon size={13} aria-hidden="true" />
                    <span>
                      {t(
                        `track.transportModes.${animatedPosition?.transportMode ?? liveLocation?.transport_mode ?? 'bike'}`,
                      )}
                    </span>
                    <span>·</span>
                    <span>{t('track.verifiedVolunteer')}</span>
                  </div>
                </div>
              </div>
              <span className="rounded-full bg-white dark:bg-[#1C1C1C] border border-[#E5E5E5] dark:border-[#3A3A3A] px-2.5 py-1 text-[11px] font-bold text-[#0F0F0F] dark:text-white shrink-0">
                {effectiveStatus}
              </span>
            </div>
          )}

          {/* Calm completion card when Rescued */}
          {isRescued && (
            <div
              data-testid="rescued-completion-card"
              className="rounded-2xl border border-[#0F766E]/40 bg-[#F0FDFA] dark:bg-[#0D2624] p-4 space-y-3"
            >
              <div className="flex items-start gap-3">
                <CheckCircle2
                  size={22}
                  className="text-[#0F766E] dark:text-[#5EEAD4] shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <div className="space-y-1">
                  <p className="text-sm font-extrabold text-[#0F766E] dark:text-[#5EEAD4]">
                    {t('track.headline.rescued')}
                  </p>
                  <p className="text-xs text-[#115E59] dark:text-[#CCFBF1]">
                    {t('track.rescuedSummary')}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setThankSent(true)}
                  disabled={thankSent}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-[#0F766E] px-4 text-xs font-bold text-white hover:bg-[#115E59] disabled:opacity-75 cursor-pointer"
                >
                  <Heart size={13} aria-hidden="true" />
                  <span>
                    {thankSent
                      ? t('track.thankSent', { name: volunteerName })
                      : t('track.thankVolunteer')}
                  </span>
                </button>
                <Link
                  to="/report"
                  className="inline-flex min-h-[40px] items-center rounded-full border border-[#0F766E]/40 px-4 text-xs font-bold text-[#0F766E] dark:text-[#5EEAD4]"
                >
                  {t('track.reportAnother')}
                </Link>
              </div>
            </div>
          )}

          {/* Case photo + AI summary */}
          <div className="flex items-start gap-3 rounded-2xl border border-[#E5E5E5] dark:border-[#2E2E2E] p-3">
            {report.image_urls && report.image_urls[0] ? (
              <img
                src={report.image_urls[0]}
                alt={report.species || 'Reported animal'}
                className="w-16 h-16 rounded-2xl object-cover shrink-0 border border-[#E5E5E5] dark:border-[#2E2E2E]"
              />
            ) : (
              <div className="w-16 h-16 rounded-2xl bg-[#FFF7CC] dark:bg-[#2B250C] flex items-center justify-center shrink-0">
                <MapPin size={22} className="text-[#0F0F0F] dark:text-[#FFD60A]" />
              </div>
            )}
            <div className="min-w-0 flex-1 space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-wide text-[#5C5C5C] dark:text-[#A3A3A3]">
                {t('track.aiSummaryTitle')} · {report.address_label ?? t('track.coarseAreaLabel')}
              </p>
              <p className="text-xs font-medium text-[#0F0F0F] dark:text-white leading-relaxed">
                {aiBriefText || report.description || report.address_label || t('track.coarseAreaLabel')}
              </p>
              <p className="text-[11px] text-[#5C5C5C] dark:text-[#A3A3A3]">
                {t('track.coarseAreaLabel')} · {t('track.privacyParticipantNote')}
              </p>
            </div>
          </div>

          {/* Share link & Report problem controls */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => void handleShareLink()}
              className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-full bg-[#F4F4F4] dark:bg-[#262626] px-4 text-xs font-bold text-[#0F0F0F] dark:text-white hover:bg-[#E5E5E5] cursor-pointer"
            >
              {copiedShare ? <Check size={14} aria-hidden="true" /> : <Share2 size={14} aria-hidden="true" />}
              <span>{copiedShare ? t('track.linkCopied') : t('track.shareTracking')}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowProblemBox((prev) => !prev)}
              className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-full border border-[#E5E5E5] dark:border-[#3A3A3A] px-4 text-xs font-bold text-[#5C5C5C] dark:text-[#D4D4D4] hover:text-[#0F0F0F] cursor-pointer"
            >
              <AlertTriangle size={14} aria-hidden="true" />
              <span>{t('track.reportProblem')}</span>
            </button>
          </div>

          {showProblemBox && (
            <div className="rounded-2xl border border-[#E5E5E5] dark:border-[#3A3A3A] p-3 space-y-2">
              <textarea
                rows={2}
                value={problemNote}
                onChange={(e) => setProblemNote(e.target.value)}
                placeholder={t('track.reportProblem')}
                className="w-full rounded-xl border border-[#E5E5E5] dark:border-[#3A3A3A] bg-white dark:bg-[#262626] p-2.5 text-xs text-[#0F0F0F] dark:text-white"
              />
              <PillButton
                size="sm"
                variant="black"
                onClick={handleProblemSubmit}
                disabled={!problemNote.trim()}
              >
                {t('common.submit', { defaultValue: 'Submit' })}
              </PillButton>
            </div>
          )}

          {problemSent && (
            <p className="text-xs font-semibold text-[#0F766E] dark:text-[#5EEAD4]">
              {t('track.problemSubmitted')}
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
