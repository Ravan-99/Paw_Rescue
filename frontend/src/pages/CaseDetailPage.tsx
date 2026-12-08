import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Bike,
  Car,
  CheckCircle2,
  Crosshair,
  ExternalLink,
  Footprints,
  MapPin,
  Navigation,
  Pause,
  Play,
  Radio,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { LeafletMap, type LeafletMapMarker } from '../components/LeafletMap';
import { VolunteerSimulator } from '../components/dev/VolunteerSimulator';
import { isSimulatorEnabled } from '../components/dev/simulatorConfig';
import {
  ConfidenceBar,
  PillButton,
  SeverityChip,
  Skeleton,
  SlideToAccept,
} from '../components/ui';
import type { SeverityLevel } from '../design/tokens';
import { useAuth } from '../context/useAuth';
import { useCaseLiveTracking } from '../hooks/useCaseLiveTracking';
import { useVolunteerLiveBroadcast } from '../hooks/useVolunteerLiveBroadcast';
import { useUiStore } from '../stores/uiStore';
import {
  acceptReport,
  ApiError,
  fetchReportById,
  releaseRescueCase,
  submitAiFeedback,
  updateReportStatus,
  type AIFeedbackField,
  type PublicReportSummary,
  type ReportStatus,
  type TransportMode,
  type VolunteerReportDetail,
} from '../lib/api';

function getSeverityLevel(value: number | null | undefined): SeverityLevel {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'moderate';
  if (value >= 0.85) return 'critical';
  if (value >= 0.65) return 'high';
  if (value >= 0.35) return 'moderate';
  return 'low';
}

function toGoogleTravelMode(mode: TransportMode): string {
  switch (mode) {
    case 'walking':
      return 'walking';
    case 'car':
    case 'rickshaw':
      return 'driving';
    case 'bike':
    default:
      return 'bicycling';
  }
}

export function CaseDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { t, i18n } = useTranslation();
  const { session, user, role } = useAuth();
  const isRescuer = role === 'volunteer' || role === 'organization';
  const theme = useUiStore((s) => s.theme);
  const isBangla = i18n.language.startsWith('bn');

  const [report, setReport] = useState<VolunteerReportDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);

  const [statusNote, setStatusNote] = useState('');
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const [showReleaseModal, setShowReleaseModal] = useState(false);
  const [releaseReason, setReleaseReason] = useState('');
  const [releasing, setReleasing] = useState(false);
  const [releaseErr, setReleaseErr] = useState<string | null>(null);

  const [aiField, setAiField] = useState<AIFeedbackField>('species');
  const [aiHumanValue, setAiHumanValue] = useState('');
  const [savingFeedback, setSavingFeedback] = useState(false);
  const [autoFollow, setAutoFollow] = useState(true);

  const loadCase = useCallback(async () => {
    if (!id) {
      setErrorMsg(t('caseDetail.notFound'));
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = (await fetchReportById(
        id,
        session?.access_token,
      )) as VolunteerReportDetail | PublicReportSummary;
      const normalized: VolunteerReportDetail = {
        ...data,
        exact_location:
          'exact_location' in data && data.exact_location
            ? data.exact_location
            : data.coarse_location,
      };
      setReport(normalized);
    } catch (err) {
      setErrorMsg(
        err instanceof Error && err.message ? err.message : t('caseDetail.notFound'),
      );
    } finally {
      setLoading(false);
    }
  }, [id, session?.access_token, t]);

  useEffect(() => {
    void loadCase();
  }, [loadCase]);

  const isActiveCase =
    report?.status === 'Accepted' || report?.status === 'In Progress';

  const {
    liveState,
    animatedPosition,
    route,
    staleness,
    resync,
  } = useCaseLiveTracking({
    reportId: id,
    accessToken: session?.access_token,
    reportStatus: report?.status,
    targetLocation: report?.exact_location ?? null,
    enabled: Boolean(id && session?.access_token && isActiveCase),
  });

  const isAssignedToCurrentUser = useMemo(() => {
    if (!user?.id || !isActiveCase) return false;
    return Boolean(
      liveState?.assigned_volunteer?.id &&
        liveState.assigned_volunteer.id === user.id,
    );
  }, [isActiveCase, liveState?.assigned_volunteer?.id, user?.id]);

  const {
    isSharing,
    isPaused,
    gpsStatus,
    wakeLockActive,
    isBackgrounded,
    transportMode,
    lastSentPosition,
    lastAccuracyMeters,
    arrivedMarked,
    setTransportMode,
    startSharing,
    stopSharing,
    markArrivedOnScene,
    pushSimulatedSample,
  } = useVolunteerLiveBroadcast({
    reportId: id,
    accessToken: session?.access_token,
    volunteerId: user?.id,
    reportStatus: report?.status,
    enabled: Boolean(isRescuer && isActiveCase && isAssignedToCurrentUser),
  });

  async function handleAccept() {
    if (!report) return;
    setActionErr(null);
    setActionMsg(null);
    try {
      await acceptReport(session?.access_token, report.id);
      setReport((prev) => (prev ? { ...prev, status: 'Accepted' } : prev));
      setActionMsg(t('caseDetail.acceptedSuccess'));
      void resync();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setActionErr(t('caseDetail.takenError'));
      } else {
        setActionErr(
          err instanceof Error && err.message
            ? err.message
            : t('volunteer.acceptErrorFallback'),
        );
      }
      throw err;
    }
  }

  async function handleStatusUpdate(nextStatus: ReportStatus) {
    if (!report) return;
    setUpdatingStatus(true);
    setActionErr(null);
    setActionMsg(null);
    try {
      await updateReportStatus(
        session?.access_token,
        report.id,
        nextStatus,
        statusNote,
      );
      setReport((prev) => (prev ? { ...prev, status: nextStatus } : prev));
      setStatusNote('');
      setActionMsg(
        t('volunteer.statusUpdateSuccess', {
          status: nextStatus,
          id: report.id,
        }),
      );
      void resync();
    } catch (err) {
      setActionErr(
        err instanceof Error && err.message
          ? err.message
          : t('volunteer.statusUpdateErrorFallback'),
      );
    } finally {
      setUpdatingStatus(false);
    }
  }

  async function handleReleaseCase() {
    if (!report) return;
    setReleasing(true);
    setReleaseErr(null);
    setActionErr(null);
    try {
      await releaseRescueCase(
        session?.access_token,
        report.id,
        releaseReason.trim() || undefined,
      );
      await stopSharing().catch(() => {});
      setShowReleaseModal(false);
      setReleaseReason('');
      setActionMsg(t('caseDetail.releasedSuccess'));
      setReport((prev) => (prev ? { ...prev, status: 'Pending' } : prev));
      void navigate('/volunteer');
    } catch (err) {
      setReleaseErr(
        err instanceof Error && err.message
          ? err.message
          : t('volunteer.statusUpdateErrorFallback'),
      );
    } finally {
      setReleasing(false);
    }
  }

  async function handleAiFeedbackSubmit(e: FormEvent) {
    e.preventDefault();
    if (!report) return;
    const trimmed = aiHumanValue.trim();
    if (!trimmed) {
      setActionErr(t('volunteer.aiOverrideRequired'));
      return;
    }
    setSavingFeedback(true);
    setActionErr(null);
    setActionMsg(null);

    const aiValue =
      aiField === 'species'
        ? String(report.species ?? 'unknown')
        : aiField === 'condition'
          ? String(report.condition)
          : String(report.severity ?? '0.5');

    try {
      await submitAiFeedback(session?.access_token, report.id, {
        field: aiField,
        ai_value: aiValue,
        human_value: trimmed,
      });
      setAiHumanValue('');
      setActionMsg(
        t('volunteer.aiOverrideSuccess', { field: aiField, id: report.id }),
      );
    } catch (err) {
      setActionErr(
        err instanceof Error && err.message
          ? err.message
          : t('volunteer.aiOverrideErrorFallback'),
      );
    } finally {
      setSavingFeedback(false);
    }
  }

  const summaryText = isBangla
    ? report?.condition_summary_bn || report?.condition_summary_en
    : report?.condition_summary_en || report?.condition_summary_bn;

  const volunteerPos = useMemo(
    () =>
      animatedPosition ??
      (lastSentPosition ? { ...lastSentPosition, heading: null, isPaused } : null),
    [animatedPosition, isPaused, lastSentPosition],
  );

  const fitBoundsPoints = useMemo(() => {
    if (!report) return null;
    if (isActiveCase && volunteerPos) {
      return [
        { lat: volunteerPos.lat, lng: volunteerPos.lng },
        report.exact_location,
      ];
    }
    return [report.exact_location];
  }, [isActiveCase, report, volunteerPos]);

  const marker: LeafletMapMarker[] = report
    ? [
        {
          id: report.id,
          lat: report.exact_location.lat,
          lng: report.exact_location.lng,
          status: report.status,
          severity: report.severity,
          species: report.species,
          title: `${report.species ?? t('report.aiUnknown')} · ${report.condition}`,
          subtitle: report.address_label ?? undefined,
          isCoarse: false,
        },
      ]
    : [];

  const shortCaseId = report ? report.id.slice(0, 8) : '';
  const etaMinutes =
    route && typeof route.durationMin === 'number'
      ? Math.max(1, Math.round(route.durationMin))
      : null;
  const distanceKm =
    route && typeof route.distanceKm === 'number'
      ? route.distanceKm.toFixed(1)
      : null;

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          to={role === 'admin' ? '/admin' : '/volunteer'}
          className="inline-flex min-h-[44px] items-center gap-2 text-sm font-semibold text-[#5C5C5C] hover:text-[#0F0F0F] dark:text-[#A3A3A3] dark:hover:text-white"
        >
          <ArrowLeft size={16} aria-hidden="true" />
          <span>
            {role === 'admin'
              ? t('admin.backToAdmin')
              : t('caseDetail.backToQueue')}
          </span>
        </Link>

        {report && (
          <div className="flex flex-wrap items-center gap-2">
            {report.escalated_at && (
              <span className="px-3 py-1 rounded-full bg-[#FEE2E2] text-[#991B1B] text-xs font-bold">
                {t('caseDetail.escalatedBadge')}
              </span>
            )}
            <SeverityChip severity={getSeverityLevel(report.severity)} />
            <span className="px-3 py-1 rounded-full bg-[#0F0F0F] text-white dark:bg-white dark:text-[#0F0F0F] text-xs font-bold">
              {report.status}
            </span>
          </div>
        )}
      </div>

      {loading && (
        <div className="space-y-4" aria-label={t('caseDetail.loading')}>
          <Skeleton className="h-[360px] w-full rounded-[32px]" />
          <Skeleton className="h-44 w-full rounded-[28px]" />
        </div>
      )}

      {!loading && errorMsg && (
        <div className="notice-box error" role="alert">
          <AlertCircle size={18} aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      {!loading && report && (
        <div className="space-y-5">
          {/* Mandatory live-location sharing banner when volunteer is sharing or paused */}
          {isRescuer && isActiveCase && isAssignedToCurrentUser && (
            <div
              role="status"
              data-testid="volunteer-sharing-banner"
              className={`rounded-3xl border px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 shadow-xs ${
                isPaused || !isSharing
                  ? 'border-[#F59E0B] bg-[#FFFBEB] dark:bg-[#241E0A] text-[#0F0F0F] dark:text-[#FDE68A]'
                  : 'border-[#0F0F0F] bg-[#0F0F0F] text-white'
              }`}
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <Radio
                  size={18}
                  className={
                    isPaused || !isSharing
                      ? 'text-[#D97706] shrink-0 mt-0.5'
                      : 'text-[#FFD60A] animate-pulse shrink-0 mt-0.5'
                  }
                  aria-hidden="true"
                />
                <div className="space-y-0.5">
                  <p className="text-sm font-extrabold">
                    {isPaused || !isSharing
                      ? t('caseDetail.sharingPausedBanner')
                      : t('caseDetail.sharingBanner', { shortId: shortCaseId })}
                  </p>
                  <p
                    className={`text-xs ${
                      isPaused || !isSharing
                        ? 'text-[#78350F] dark:text-[#FCD34D]'
                        : 'text-[#D4D4D4]'
                    }`}
                  >
                    {t('caseDetail.foregroundTip')}
                    {wakeLockActive ? ` · ${t('caseDetail.wakeLockActive')}` : ''}
                  </p>
                </div>
              </div>

              <button
                type="button"
                data-testid="stop-sharing-btn"
                onClick={() => {
                  if (isSharing && !isPaused) {
                    void stopSharing();
                  } else {
                    startSharing();
                  }
                }}
                className={`inline-flex min-h-[42px] items-center gap-1.5 rounded-full px-4 text-xs font-extrabold cursor-pointer ${
                  isPaused || !isSharing
                    ? 'bg-[#0F0F0F] text-[#FFD60A] hover:bg-[#262626]'
                    : 'bg-[#FFD60A] text-[#0F0F0F] hover:bg-[#EAC300]'
                }`}
              >
                {isPaused || !isSharing ? (
                  <>
                    <Play size={13} aria-hidden="true" />
                    <span>{t('caseDetail.resumeSharing')}</span>
                  </>
                ) : (
                  <>
                    <Pause size={13} aria-hidden="true" />
                    <span>{t('caseDetail.stopSharing')}</span>
                  </>
                )}
              </button>
            </div>
          )}

          {/* Background / GPS status warnings */}
          {isRescuer && isActiveCase && isBackgrounded && isSharing && !isPaused && (
            <div className="notice-box error" role="alert">
              <AlertTriangle size={18} aria-hidden="true" />
              <span>{t('caseDetail.foregroundWarning')}</span>
            </div>
          )}

          {isRescuer && isActiveCase && gpsStatus === 'denied' && (
            <div className="notice-box error" role="alert">
              <AlertTriangle size={18} aria-hidden="true" />
              <span>{t('caseDetail.gpsDenied')}</span>
            </div>
          )}

          {isRescuer && isActiveCase && gpsStatus === 'insecure_context' && (
            <div className="notice-box error" role="alert">
              <AlertTriangle size={18} aria-hidden="true" />
              <span>{t('caseDetail.gpsInsecureContext')}</span>
            </div>
          )}

          {isRescuer && isActiveCase && gpsStatus === 'unavailable' && (
            <div className="notice-box info" role="status">
              <AlertTriangle size={18} aria-hidden="true" />
              <span>{t('caseDetail.gpsUnavailable')}</span>
            </div>
          )}

          {isRescuer &&
            isActiveCase &&
            gpsStatus === 'low_accuracy' &&
            lastAccuracyMeters !== null && (
              <div className="notice-box info" role="status">
                <AlertTriangle size={18} aria-hidden="true" />
                <span>
                  {t('caseDetail.gpsLowAccuracy', { meters: lastAccuracyMeters })}
                </span>
              </div>
            )}

          {actionErr && (
            <div className="notice-box error" role="alert">
              <AlertCircle size={18} aria-hidden="true" />
              <span>{actionErr}</span>
            </div>
          )}

          {actionMsg && (
            <div className="notice-box info" role="status">
              <CheckCircle2 size={18} aria-hidden="true" />
              <span>{actionMsg}</span>
            </div>
          )}

          {/* Uber Navigation Map Card */}
          <section className="relative overflow-hidden rounded-[32px] border border-[#E5E5E5] dark:border-[#2E2E2E] bg-white dark:bg-[#1C1C1C] shadow-sm">
            {/* Big Floating ETA Card over top of map */}
            <div className="pointer-events-none absolute top-3 left-3 right-3 z-20 flex flex-wrap items-start justify-between gap-2">
              <div className="pointer-events-auto rounded-2xl bg-[#0F0F0F]/92 text-white backdrop-blur-md px-4 py-2.5 shadow-lg max-w-sm">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#FFD60A]">
                  {(report.species || t('report.aiUnknown')) +
                    ' · ' +
                    t(`report.conditions.${report.condition}`, {
                      defaultValue: report.condition,
                    })}
                </p>
                {isActiveCase && etaMinutes !== null && distanceKm !== null ? (
                  <p className="text-lg font-black tabular-nums leading-snug">
                    ~{etaMinutes} min · {distanceKm} km{' '}
                    <span className="text-xs font-semibold text-[#D4D4D4]">
                      {t('caseDetail.etaCardRemaining')}
                      {route?.isApprox ? ` (${t('track.approxTag')})` : ''}
                    </span>
                  </p>
                ) : (
                  <p className="text-sm font-bold text-white">
                    {report.address_label ||
                      `${report.exact_location.lat.toFixed(4)}, ${report.exact_location.lng.toFixed(4)}`}
                  </p>
                )}
              </div>

              <div className="pointer-events-auto flex items-center gap-2">
                {!autoFollow && isActiveCase && (
                  <button
                    type="button"
                    onClick={() => setAutoFollow(true)}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full bg-[#0F0F0F] px-3.5 text-xs font-bold text-[#FFD60A] shadow-lg cursor-pointer"
                  >
                    <Crosshair size={14} aria-hidden="true" />
                    <span>{t('track.recenter')}</span>
                  </button>
                )}
                <a
                  href={`https://www.google.com/maps/dir/?api=1&destination=${report.exact_location.lat},${report.exact_location.lng}&travelmode=${toGoogleTravelMode(transportMode)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-full bg-[#FFD60A] px-4 text-xs font-extrabold text-[#0F0F0F] shadow-lg hover:bg-[#EAC300]"
                >
                  <Navigation size={14} aria-hidden="true" />
                  <span>{t('caseDetail.openGoogleMaps')}</span>
                  <ExternalLink size={12} aria-hidden="true" />
                </a>
              </div>
            </div>

            <LeafletMap
              variant={theme === 'dark' ? 'dark' : 'light'}
              center={report.exact_location}
              zoom={15}
              height="400px"
              className="!m-0"
              markers={marker}
              selectedLocation={report.exact_location}
              routePoints={isActiveCase && route?.points ? route.points : []}
              routeIsApprox={Boolean(route?.isApprox)}
              fitBoundsPoints={fitBoundsPoints}
              fitPaddingTop={86}
              fitPaddingBottom={44}
              autoFollow={autoFollow}
              onUserPan={() => setAutoFollow(false)}
              liveBeacon={
                isActiveCase && volunteerPos
                  ? {
                      lat: volunteerPos.lat,
                      lng: volunteerPos.lng,
                      heading: volunteerPos.heading,
                      isStale: staleness.isStale,
                      isPaused,
                    }
                  : null
              }
              ariaLabel={t('volunteer.mapAriaLabel')}
            />

            {/* Bottom Navigation Controls */}
            <div className="p-5 space-y-4 border-t border-[#E5E5E5] dark:border-[#2E2E2E]">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5C5C5C] dark:text-[#A3A3A3]">
                <span className="font-mono">
                  {t('caseDetail.coordinatesLabel')}:{' '}
                  {report.exact_location.lat.toFixed(5)},{' '}
                  {report.exact_location.lng.toFixed(5)}
                  {report.address_label ? ` · ${report.address_label}` : ''}
                </span>
                <span>{t('caseDetail.exactPrivacyNote')}</span>
              </div>

              {/* Accept button if still Pending */}
              {isRescuer && report.status === 'Pending' && (
                <SlideToAccept
                  label={t('caseDetail.slideToAccept')}
                  onAccept={() => void handleAccept()}
                />
              )}

              {/* Active Navigation Controls: Transport Mode + Arrival/Rescue Actions */}
              {isRescuer && isActiveCase && (
                <div className="space-y-4">
                  {/* Transport mode selector */}
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-[#5C5C5C] dark:text-[#A3A3A3] mr-1">
                      {t('caseDetail.transportModeLabel')}:
                    </span>
                    {(
                      [
                        { mode: 'walking', icon: Footprints },
                        { mode: 'bike', icon: Bike },
                        { mode: 'car', icon: Car },
                        { mode: 'rickshaw', icon: Bike },
                      ] as const
                    ).map(({ mode, icon: ModeIcon }) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setTransportMode(mode)}
                        className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-3.5 text-xs font-bold border cursor-pointer transition-colors ${
                          transportMode === mode
                            ? 'bg-[#0F0F0F] text-[#FFD60A] border-[#0F0F0F] dark:bg-[#FFD60A] dark:text-[#0F0F0F]'
                            : 'bg-[#F4F4F4] dark:bg-[#262626] text-[#0F0F0F] dark:text-white border-[#E5E5E5] dark:border-[#3A3A3A]'
                        }`}
                      >
                        <ModeIcon size={13} aria-hidden="true" />
                        <span>{t(`track.transportModes.${mode}`)}</span>
                      </button>
                    ))}
                  </div>

                  {/* Primary action buttons */}
                  <div className="flex flex-wrap gap-2.5">
                    {!arrivedMarked && (
                      <PillButton
                        variant="yellow"
                        onClick={() => void markArrivedOnScene()}
                      >
                        <MapPin size={14} aria-hidden="true" />
                        <span>{t('caseDetail.arrivedBtn')}</span>
                      </PillButton>
                    )}

                    {report.status === 'Accepted' && (
                      <PillButton
                        variant="black"
                        disabled={updatingStatus}
                        onClick={() => void handleStatusUpdate('In Progress')}
                      >
                        {t('caseDetail.startRescueBtn')}
                      </PillButton>
                    )}

                    <PillButton
                      variant="black"
                      disabled={updatingStatus}
                      onClick={() => void handleStatusUpdate('Rescued')}
                    >
                      {t('caseDetail.markRescuedBtn')}
                    </PillButton>

                    <PillButton
                      variant="white"
                      disabled={updatingStatus || releasing}
                      onClick={() => setShowReleaseModal(true)}
                    >
                      <XCircle size={14} aria-hidden="true" />
                      <span>{t('caseDetail.cantContinueBtn')}</span>
                    </PillButton>
                  </div>

                  <input
                    type="text"
                    value={statusNote}
                    onChange={(e) => setStatusNote(e.target.value)}
                    placeholder={t('volunteer.statusNotePlaceholder')}
                    aria-label={t('volunteer.statusNoteLabel')}
                    className="form-input"
                  />
                </div>
              )}
            </div>
          </section>

          {/* DEV / DEMO Volunteer GPS Simulator (hidden cleanly in prod builds) */}
          {isSimulatorEnabled() && isRescuer && isActiveCase && (
            <VolunteerSimulator
              reportId={report.id}
              targetLocation={report.exact_location}
              transportMode={transportMode}
              isActiveCase={Boolean(isActiveCase)}
              onPushSample={pushSimulatedSample}
            />
          )}

          {/* Case Photos & Description */}
          {(report.description || (report.image_urls && report.image_urls.length > 0)) && (
            <section className="rounded-[28px] bg-white dark:bg-[#1C1C1C] border border-[#E5E5E5] dark:border-[#2E2E2E] p-6 space-y-4">
              {report.description && (
                <p className="text-sm text-[#0F0F0F] dark:text-neutral-200">
                  {report.description}
                </p>
              )}
              {report.image_urls && report.image_urls.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {report.image_urls.map((imgUrl, idx) => (
                    <a
                      key={`${imgUrl}-${idx}`}
                      href={imgUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="block overflow-hidden rounded-2xl border border-[#E5E5E5] dark:border-[#2E2E2E] bg-[#F7F7F7] dark:bg-[#141414]"
                    >
                      <img
                        src={imgUrl}
                        alt={`${report.species ?? 'Animal'} ${idx + 1}`}
                        className="w-full h-52 object-cover hover:scale-[1.02] transition-transform"
                        loading="lazy"
                      />
                    </a>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* AI Rescue Brief + Equipment Checklist */}
          <section className="rounded-[28px] bg-white dark:bg-[#1C1C1C] border border-[#FFD60A]/60 p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-extrabold text-[#0F0F0F] dark:text-white flex items-center gap-2">
                <Sparkles size={18} className="text-[#FFD60A]" aria-hidden="true" />
                <span>{t('caseDetail.rescueBriefHeading')}</span>
              </h2>
              <span className="px-3 py-1 rounded-full bg-[#FFF7CC] text-[#0F0F0F] text-xs font-bold border border-[#FFD60A]">
                {t('report.aiBadge')}
              </span>
            </div>

            {typeof report.ai_confidence === 'number' && (
              <ConfidenceBar
                label={t('report.aiConfidence')}
                value={report.ai_confidence}
              />
            )}

            {summaryText && (
              <p className="text-sm text-[#0F0F0F] dark:text-neutral-200">
                {summaryText}
              </p>
            )}

            {report.distress_signs && report.distress_signs.length > 0 && (
              <p className="text-xs text-[#5C5C5C] dark:text-[#A3A3A3]">
                <strong>{t('caseDetail.distressPrefix')}</strong>{' '}
                {report.distress_signs.join(', ')}
              </p>
            )}

            {report.mobility && (
              <p className="text-xs text-[#5C5C5C] dark:text-[#A3A3A3]">
                <strong>{t('report.wizard.mobilityLabel')}:</strong>{' '}
                {report.mobility}
              </p>
            )}

            {report.equipment_needed && report.equipment_needed.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-xs font-bold text-[#5C5C5C] dark:text-[#A3A3A3]">
                  {t('caseDetail.equipmentHeading')}
                </p>
                <div className="flex flex-wrap gap-2">
                  {report.equipment_needed.map((item) => (
                    <span
                      key={item}
                      className="px-3 py-1.5 rounded-full bg-[#FFF7CC] dark:bg-[#2A2309] text-[#0F0F0F] dark:text-[#FDE68A] border border-[#FFD60A]/50 text-xs font-bold"
                    >
                      {item}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* AI Feedback Override (rescuer only, never admin) */}
          {isRescuer && (
            <section className="rounded-[28px] bg-white dark:bg-[#1C1C1C] border border-[#E5E5E5] dark:border-[#2E2E2E] p-6 space-y-4">
              <h2 className="text-base font-extrabold text-[#0F0F0F] dark:text-white">
                {t('caseDetail.overrideHeading')}
              </h2>

              <form
                onSubmit={(e) => void handleAiFeedbackSubmit(e)}
                className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end"
              >
                <div className="form-group">
                  <label htmlFor="case-ai-field">
                    {t('volunteer.aiOverrideFieldLabel')}
                  </label>
                  <select
                    id="case-ai-field"
                    className="form-select"
                    value={aiField}
                    onChange={(e) => setAiField(e.target.value as AIFeedbackField)}
                  >
                    <option value="species">
                      {t('volunteer.aiOverrideFields.species')}
                    </option>
                    <option value="condition">
                      {t('volunteer.aiOverrideFields.condition')}
                    </option>
                    <option value="severity">
                      {t('volunteer.aiOverrideFields.severity')}
                    </option>
                  </select>
                </div>

                <div className="form-group">
                  <label htmlFor="case-ai-value">
                    {t('volunteer.aiOverrideValueLabel')}
                  </label>
                  <input
                    id="case-ai-value"
                    type="text"
                    className="form-input"
                    value={aiHumanValue}
                    onChange={(e) => setAiHumanValue(e.target.value)}
                    placeholder={t('volunteer.aiOverrideSpeciesPlaceholder')}
                  />
                </div>

                <PillButton type="submit" variant="black" disabled={savingFeedback}>
                  {savingFeedback
                    ? t('volunteer.aiOverrideSubmitting')
                    : t('volunteer.aiOverrideSubmit')}
                </PillButton>
              </form>
            </section>
          )}
        </div>
      )}

      {/* Release Case Modal ("Can't continue") */}
      {showReleaseModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="release-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md rounded-[28px] bg-white dark:bg-[#1C1C1C] border border-[#E5E5E5] dark:border-[#2E2E2E] p-6 shadow-2xl space-y-4">
            <h2
              id="release-modal-title"
              className="heading-display text-xl text-[#0F0F0F] dark:text-white"
            >
              {t('caseDetail.releaseModalTitle')}
            </h2>
            <p className="text-sm text-[#5C5C5C] dark:text-[#A3A3A3]">
              {t('caseDetail.releaseModalBody')}
            </p>
            <label className="block space-y-1.5 text-xs font-bold text-[#0F0F0F] dark:text-white">
              <span>{t('caseDetail.releaseReasonLabel')}</span>
              <textarea
                rows={2}
                value={releaseReason}
                onChange={(e) => setReleaseReason(e.target.value)}
                placeholder={t('caseDetail.releaseReasonPlaceholder')}
                className="w-full rounded-xl border border-[#E5E5E5] dark:border-[#3A3A3A] bg-white dark:bg-[#262626] p-3 text-sm font-normal text-[#0F0F0F] dark:text-white"
              />
            </label>
            {releaseErr && (
              <div className="notice-box error" role="alert">
                <AlertCircle size={16} aria-hidden="true" />
                <span>{releaseErr}</span>
              </div>
            )}
            <div className="flex items-center justify-end gap-2 pt-2">
              <PillButton
                variant="white"
                onClick={() => {
                  setReleaseErr(null);
                  setShowReleaseModal(false);
                }}
                disabled={releasing}
              >
                {t('caseDetail.releaseCancel')}
              </PillButton>
              <PillButton
                variant="black"
                disabled={releasing}
                onClick={() => void handleReleaseCase()}
              >
                {t('caseDetail.releaseConfirm')}
              </PillButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
