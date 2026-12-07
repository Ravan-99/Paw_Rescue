import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  CheckCircle2,
  GitMerge,
  HeartHandshake,
  Info,
  MapPin,
  Navigation,
  Power,
  RefreshCw,
  ShieldAlert,
  SlidersHorizontal,
  UserPlus,
} from 'lucide-react';
import { LeafletMap, type LeafletMapMarker } from '../components/LeafletMap';
import {
  ConfidenceBar,
  EmptyState,
  PillButton,
  SeverityChip,
  SlideToAccept,
} from '../components/ui';
import type { SeverityLevel } from '../design/tokens';
import { useAuth } from '../context/useAuth';
import { useRealtimeReports } from '../hooks/useRealtimeReports';
import { useUiStore } from '../stores/uiStore';
import {
  acceptReport,
  confirmDuplicate,
  fetchNearbyReports,
  registerVolunteer,
  submitAiFeedback,
  updateReportStatus,
  updateVolunteerAvailability,
  type AIFeedbackField,
  type ConditionType,
  type DuplicateAction,
  type GeoPoint,
  type ReportStatus,
  type VolunteerReportDetail,
} from '../lib/api';

const DEFAULT_CENTER: GeoPoint = { lat: 23.8103, lng: 90.4125 };

function formatConfidence(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return '—';
  }
  return `${Math.round(value * 100)}%`;
}

function getSeverityLevel(value: number | null | undefined): SeverityLevel {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return 'moderate';
  }
  if (value >= 0.85) return 'critical';
  if (value >= 0.65) return 'high';
  if (value >= 0.35) return 'moderate';
  return 'low';
}

export function VolunteerDashboardPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { user, session, role, isVolunteerOrAbove } = useAuth();
  const addToast = useUiStore((s) => s.addToast);

  // Availability & live alert state
  const [isOnDuty, setIsOnDuty] = useState(true);
  const [shareLocation, setShareLocation] = useState(true);
  const [updatingAvailability, setUpdatingAvailability] = useState(false);
  const [liveAlertReportId, setLiveAlertReportId] = useState<string | null>(null);

  // Registration state (for public_user / unverified)
  const [regRole, setRegRole] = useState<'volunteer' | 'organization'>('volunteer');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [organizationName, setOrganizationName] = useState('');
  const [isRegistering, setIsRegistering] = useState(false);
  const [regError, setRegError] = useState<string | null>(null);
  const [regPending, setRegPending] = useState(false);

  // Nearby rescue queue state (for verified volunteer/organization/admin)
  const [centerLat, setCenterLat] = useState<string>(String(DEFAULT_CENTER.lat));
  const [centerLng, setCenterLng] = useState<string>(String(DEFAULT_CENTER.lng));
  const [radiusKm, setRadiusKm] = useState<string>('10');
  const [isLocating, setIsLocating] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);

  const [reports, setReports] = useState<VolunteerReportDetail[]>([]);
  const [loadingQueue, setLoadingQueue] = useState(false);
  const [queueError, setQueueError] = useState<string | null>(null);
  const [acceptingId, setAcceptingId] = useState<string | null>(null);
  const [updatingStatusId, setUpdatingStatusId] = useState<string | null>(null);
  const [statusNotes, setStatusNotes] = useState<Record<string, string>>({});
  const [expandedAiId, setExpandedAiId] = useState<string | null>(null);
  const [aiField, setAiField] = useState<AIFeedbackField>('species');
  const [aiHumanValue, setAiHumanValue] = useState<string>('');
  const [submittingAiId, setSubmittingAiId] = useState<string | null>(null);
  const [processingDupKey, setProcessingDupKey] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  const parsedCenter: GeoPoint = useMemo(() => {
    const lat = Number.parseFloat(centerLat);
    const lng = Number.parseFloat(centerLng);
    if (
      Number.isFinite(lat) &&
      Number.isFinite(lng) &&
      lat >= -90 &&
      lat <= 90 &&
      lng >= -180 &&
      lng <= 180
    ) {
      return { lat, lng };
    }
    return DEFAULT_CENTER;
  }, [centerLat, centerLng]);

  const loadNearby = useCallback(
    async (lat: number, lng: number, radius: number) => {
      setLoadingQueue(true);
      setQueueError(null);
      try {
        const res = await fetchNearbyReports(
          session?.access_token,
          lat,
          lng,
          radius,
        );
        setReports(res.items ?? []);
      } catch (err) {
        const message =
          err instanceof Error ? err.message : t('volunteer.loadErrorFallback');
        setQueueError(message);
      } finally {
        setLoadingQueue(false);
      }
    },
    [session?.access_token, t],
  );

  useEffect(() => {
    if (!isVolunteerOrAbove) {
      return;
    }
    const r = Number.parseFloat(radiusKm);
    void loadNearby(
      parsedCenter.lat,
      parsedCenter.lng,
      Number.isFinite(r) && r > 0 ? r : 10,
    );
    // Initial load when verified volunteer opens dashboard
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isVolunteerOrAbove]);

  useRealtimeReports({
    enabled: isVolunteerOrAbove && isOnDuty,
    onReportChange: (payload) => {
      if (
        payload.eventType === 'INSERT' &&
        payload.new?.status === 'Pending' &&
        typeof payload.new.id === 'string'
      ) {
        setLiveAlertReportId(payload.new.id);
        addToast({
          title: t('volunteer.liveAlertTitle'),
          description: t('volunteer.liveAlertBody'),
          variant: 'warning',
        });
        const r = Number.parseFloat(radiusKm);
        void loadNearby(
          parsedCenter.lat,
          parsedCenter.lng,
          Number.isFinite(r) && r > 0 ? r : 10,
        );
      }
    },
  });

  async function handleToggleOnDuty() {
    const next = !isOnDuty;
    setIsOnDuty(next);
    setUpdatingAvailability(true);
    try {
      await updateVolunteerAvailability(session?.access_token, {
        is_on_duty: next,
        share_location: shareLocation,
        lat: shareLocation ? parsedCenter.lat : undefined,
        lng: shareLocation ? parsedCenter.lng : undefined,
      });
      setActionMessage(t('volunteer.availabilityUpdated'));
    } catch {
      setQueueError(t('volunteer.availabilityError'));
    } finally {
      setUpdatingAvailability(false);
    }
  }

  async function handleToggleShareLocation() {
    const next = !shareLocation;
    setShareLocation(next);
    setUpdatingAvailability(true);
    try {
      await updateVolunteerAvailability(session?.access_token, {
        is_on_duty: isOnDuty,
        share_location: next,
        lat: next ? parsedCenter.lat : undefined,
        lng: next ? parsedCenter.lng : undefined,
      });
      setActionMessage(t('volunteer.availabilityUpdated'));
    } catch {
      setQueueError(t('volunteer.availabilityError'));
    } finally {
      setUpdatingAvailability(false);
    }
  }

  function handleUseMyGps() {
    setGpsError(null);
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsError(t('report.gpsUnsupported'));
      return;
    }
    setIsLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        setCenterLat(lat.toFixed(6));
        setCenterLng(lng.toFixed(6));
        setIsLocating(false);
        const r = Number.parseFloat(radiusKm);
        void loadNearby(lat, lng, Number.isFinite(r) && r > 0 ? r : 10);
      },
      (err) => {
        setGpsError(t('report.gpsError', { message: err.message }));
        setIsLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 },
    );
  }

  function handleSearchSubmit(event: FormEvent) {
    event.preventDefault();
    const r = Number.parseFloat(radiusKm);
    void loadNearby(
      parsedCenter.lat,
      parsedCenter.lng,
      Number.isFinite(r) && r > 0 ? r : 10,
    );
  }

  async function handleAcceptRescue(reportId: string) {
    setAcceptingId(reportId);
    setQueueError(null);
    setActionMessage(null);
    try {
      await acceptReport(session?.access_token, reportId);
      setReports((prev) =>
        prev.map((item) =>
          item.id === reportId ? { ...item, status: 'Accepted' } : item,
        ),
      );
      setActionMessage(t('volunteer.acceptSuccess', { id: reportId }));
    } catch (err) {
      const message =
        err instanceof Error ? err.message : t('volunteer.acceptErrorFallback');
      setQueueError(message);
      throw err;
    } finally {
      setAcceptingId(null);
    }
  }

  function getAiValueForField(
    report: VolunteerReportDetail,
    field: AIFeedbackField,
  ): string {
    if (field === 'species') {
      return report.species ?? '';
    }
    if (field === 'condition') {
      return report.condition;
    }
    return typeof report.severity === 'number' && Number.isFinite(report.severity)
      ? String(report.severity)
      : '';
  }

  function handleToggleAiPanel(report: VolunteerReportDetail) {
    if (expandedAiId === report.id) {
      setExpandedAiId(null);
      return;
    }
    setExpandedAiId(report.id);
    setAiField('species');
    setAiHumanValue(report.species ?? '');
  }

  function handleAiFieldChange(
    report: VolunteerReportDetail,
    nextField: AIFeedbackField,
  ) {
    setAiField(nextField);
    setAiHumanValue(getAiValueForField(report, nextField));
  }

  async function handleStatusUpdate(
    reportId: string,
    nextStatus: Extract<ReportStatus, 'In Progress' | 'Rescued' | 'Cancelled'>,
  ) {
    setUpdatingStatusId(reportId);
    setQueueError(null);
    setActionMessage(null);
    try {
      await updateReportStatus(
        session?.access_token,
        reportId,
        nextStatus,
        statusNotes[reportId],
      );
      setReports((prev) =>
        prev.map((item) =>
          item.id === reportId ? { ...item, status: nextStatus } : item,
        ),
      );
      setActionMessage(
        t('volunteer.statusUpdateSuccess', { status: nextStatus, id: reportId }),
      );
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : t('volunteer.statusUpdateErrorFallback');
      setQueueError(message);
    } finally {
      setUpdatingStatusId(null);
    }
  }

  async function handleSubmitAiFeedback(
    report: VolunteerReportDetail,
    confirmAiOnly: boolean,
  ) {
    const aiValue = getAiValueForField(report, aiField) || 'unknown';
    const humanValue = confirmAiOnly ? aiValue : aiHumanValue.trim();

    if (!confirmAiOnly && humanValue.length === 0) {
      setQueueError(t('volunteer.aiOverrideRequired'));
      return;
    }

    if (!confirmAiOnly && aiField === 'severity') {
      const numeric = Number.parseFloat(humanValue);
      if (!Number.isFinite(numeric) || numeric < 0 || numeric > 1) {
        setQueueError(t('volunteer.aiOverrideRequired'));
        return;
      }
    }

    setSubmittingAiId(report.id);
    setQueueError(null);
    setActionMessage(null);
    try {
      await submitAiFeedback(session?.access_token, report.id, {
        field: aiField,
        ai_value: aiValue,
        human_value: humanValue,
      });
      if (!confirmAiOnly) {
        setReports((prev) =>
          prev.map((item) => {
            if (item.id !== report.id) {
              return item;
            }
            if (aiField === 'species') {
              return { ...item, species: humanValue };
            }
            if (aiField === 'condition') {
              return { ...item, condition: humanValue as ConditionType };
            }
            return { ...item, severity: Number.parseFloat(humanValue) };
          }),
        );
      }
      setActionMessage(
        t('volunteer.aiOverrideSuccess', { field: aiField, id: report.id }),
      );
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : t('volunteer.aiOverrideErrorFallback');
      setQueueError(message);
    } finally {
      setSubmittingAiId(null);
    }
  }

  async function handleDuplicateAction(
    reportId: string,
    duplicateOf: string,
    action: DuplicateAction,
  ) {
    const key = `${reportId}:${duplicateOf}`;
    setProcessingDupKey(key);
    setQueueError(null);
    setActionMessage(null);
    try {
      await confirmDuplicate(
        session?.access_token,
        reportId,
        duplicateOf,
        action,
      );
      setReports((prev) =>
        prev.map((item) => {
          if (item.id !== reportId) {
            return item;
          }
          if (action === 'merge') {
            return { ...item, status: 'Duplicate' };
          }
          return {
            ...item,
            duplicate_candidates: (item.duplicate_candidates ?? []).filter(
              (cand) => cand.report_id !== duplicateOf,
            ),
          };
        }),
      );
      setActionMessage(
        action === 'merge'
          ? t('volunteer.duplicateMergeSuccess', {
              id: reportId,
              target: duplicateOf,
            })
          : t('volunteer.duplicateUnmergeSuccess', { target: duplicateOf }),
      );
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : t('volunteer.duplicateErrorFallback');
      setQueueError(message);
    } finally {
      setProcessingDupKey(null);
    }
  }

  async function handleRegisterSubmit(event: FormEvent) {
    event.preventDefault();
    setRegError(null);
    setRegPending(false);

    const trimmedName = fullName.trim();
    if (trimmedName.length < 2) {
      setRegError(t('volunteer.registerNameRequired'));
      return;
    }

    setIsRegistering(true);
    try {
      const lang = i18n.language.startsWith('bn') ? 'bn' : 'en';
      await registerVolunteer(session?.access_token, {
        role: regRole,
        full_name: trimmedName,
        phone: phone.trim() || undefined,
        organization_name:
          regRole === 'organization' && organizationName.trim()
            ? organizationName.trim()
            : undefined,
        language: lang,
      });
      setRegPending(true);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : t('volunteer.registerErrorFallback');
      setRegError(message);
    } finally {
      setIsRegistering(false);
    }
  }

  const markers: LeafletMapMarker[] = useMemo(
    () =>
      reports.map((report) => {
        const conditionLabel = t(`report.conditions.${report.condition}`, {
          defaultValue: report.condition,
        });
        const title = report.species
          ? `${conditionLabel} (${report.species})`
          : conditionLabel;
        const scorePart =
          typeof report.priority_score === 'number'
            ? `S_ij: ${report.priority_score.toFixed(2)}`
            : '';
        const distPart =
          typeof report.distance_km === 'number'
            ? `${report.distance_km.toFixed(2)} km`
            : '';
        const subtitle = [report.address_label, scorePart, distPart]
          .filter(Boolean)
          .join(' · ');
        return {
          id: report.id,
          lat: report.exact_location.lat,
          lng: report.exact_location.lng,
          title,
          subtitle,
          status: report.status,
        };
      }),
    [reports, t],
  );

  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-8">
      <section
        className="rounded-[30px] bg-white dark:bg-[#1C1C1C] border border-[#E5E5E5] dark:border-[#2E2E2E] p-6 sm:p-8 shadow-sm"
        aria-labelledby="volunteer-heading"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div
              className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-[#FFD60A] text-[#0F0F0F] shrink-0"
              aria-hidden="true"
            >
              <HeartHandshake size={22} />
            </div>
            <div>
              <h1
                id="volunteer-heading"
                className="text-2xl sm:text-3xl font-extrabold tracking-tight text-[#0F0F0F] dark:text-white"
              >
                {t('volunteer.title')}
              </h1>
              <p className="text-sm text-[#5C5C5C] dark:text-[#A3A3A3] mt-0.5">
                {t('volunteer.subtitle')}
              </p>
            </div>
          </div>
          <span className="inline-flex items-center px-3.5 py-1.5 rounded-full bg-[#FFD60A]/20 border border-[#FFD60A]/50 text-xs font-bold text-[#0F0F0F] dark:text-[#FFD60A]">
            {t('volunteer.signedInRole', { role })}
          </span>
        </div>

        <div className="notice-box info mt-4" role="note">
          <Info size={18} aria-hidden="true" />
          <span>{t('volunteer.aiDisclaimer')}</span>
        </div>

        {!isVolunteerOrAbove && (
          <div className="notice-box mt-3" role="region" aria-label={t('volunteer.roleNoticeTitle')}>
            <ShieldAlert size={20} aria-hidden="true" />
            <div>
              <strong>{t('volunteer.roleNoticeTitle')}</strong>
              <p>{t('volunteer.roleNoticeBody')}</p>
              {!user && (
                <div className="mt-3">
                  <Link
                    to="/auth"
                    className="inline-flex items-center justify-center min-h-[44px] px-5 rounded-full bg-[#FFD60A] hover:bg-[#EAC300] text-[#0F0F0F] text-sm font-bold shadow-xs transition-colors"
                  >
                    {t('volunteer.signInCta')}
                  </Link>
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {!isVolunteerOrAbove ? (
        user ? (
          <section
            className="rounded-[30px] bg-white dark:bg-[#1C1C1C] border border-[#E5E5E5] dark:border-[#2E2E2E] p-6 sm:p-8 shadow-sm"
            aria-labelledby="volunteer-register-heading"
          >
          <h2
            id="volunteer-register-heading"
            className="flex items-center gap-2 text-xl font-extrabold tracking-tight text-[#0F0F0F] dark:text-white"
          >
            <UserPlus size={20} aria-hidden="true" /> {t('volunteer.registerHeading')}
          </h2>
          <p className="text-sm text-[#5C5C5C] dark:text-[#A3A3A3] mt-1 mb-4">
            {t('volunteer.registerSubtitle')}
          </p>

          {regPending && (
            <div className="notice-box info" role="status">
              <CheckCircle2 size={18} aria-hidden="true" />
              <span>{t('volunteer.verificationPendingNotice')}</span>
            </div>
          )}

          {regError && (
            <div className="notice-box error" role="alert">
              <AlertTriangle size={18} aria-hidden="true" />
              <span>{regError}</span>
            </div>
          )}

          <form onSubmit={handleRegisterSubmit} noValidate>
            <div className="form-group">
              <label htmlFor="vol-role">{t('volunteer.registerRoleLabel')}</label>
              <select
                id="vol-role"
                className="form-select"
                value={regRole}
                onChange={(e) =>
                  setRegRole(e.target.value as 'volunteer' | 'organization')
                }
              >
                <option value="volunteer">{t('auth.roles.volunteer')}</option>
                <option value="organization">{t('auth.roles.organization')}</option>
              </select>
            </div>

            <div className="form-group">
              <label htmlFor="vol-full-name">{t('auth.fullNameLabel')}</label>
              <input
                id="vol-full-name"
                type="text"
                className="form-input"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder={t('auth.fullNamePlaceholder')}
                minLength={2}
                maxLength={120}
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="vol-phone">{t('volunteer.phoneLabel')}</label>
              <input
                id="vol-phone"
                type="tel"
                className="form-input"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder={t('volunteer.phonePlaceholder')}
                maxLength={30}
              />
            </div>

            {regRole === 'organization' && (
              <div className="form-group">
                <label htmlFor="vol-org-name">
                  {t('volunteer.organizationNameLabel')}
                </label>
                <input
                  id="vol-org-name"
                  type="text"
                  className="form-input"
                  value={organizationName}
                  onChange={(e) => setOrganizationName(e.target.value)}
                  placeholder={t('volunteer.organizationNamePlaceholder')}
                  maxLength={150}
                />
              </div>
            )}

            <PillButton
              type="submit"
              variant="yellow"
              disabled={isRegistering}
            >
              {isRegistering
                ? t('volunteer.registerSubmitting')
                : t('volunteer.registerSubmit')}
            </PillButton>
          </form>
        </section>
        ) : null
      ) : (
        <>
          {/* On-Duty & Location Sharing + Quick Nav */}
          <section className="rounded-[30px] bg-white dark:bg-[#1C1C1C] border border-[#E5E5E5] dark:border-[#2E2E2E] p-5 sm:p-6 shadow-sm flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                role="switch"
                aria-checked={isOnDuty}
                disabled={updatingAvailability}
                onClick={() => void handleToggleOnDuty()}
                className={`inline-flex items-center gap-2 min-h-[44px] px-4 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                  isOnDuty
                    ? 'bg-[#0F766E] text-white'
                    : 'bg-[#F4F4F4] dark:bg-[#262626] text-[#5C5C5C] dark:text-[#A3A3A3]'
                }`}
              >
                <Power size={15} aria-hidden="true" />
                <span>
                  {isOnDuty
                    ? t('volunteer.onDutyLabel')
                    : t('volunteer.offDutyLabel')}
                </span>
              </button>

              <button
                type="button"
                role="switch"
                aria-checked={shareLocation}
                disabled={updatingAvailability}
                onClick={() => void handleToggleShareLocation()}
                className={`inline-flex items-center gap-2 min-h-[44px] px-4 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                  shareLocation
                    ? 'bg-[#FFD60A] text-[#0F0F0F]'
                    : 'bg-[#F4F4F4] dark:bg-[#262626] text-[#5C5C5C] dark:text-[#A3A3A3]'
                }`}
              >
                <Navigation size={15} aria-hidden="true" />
                <span>{t('volunteer.shareLocationLabel')}</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Link to="/my-cases">
                <PillButton variant="white" size="sm">
                  {t('volunteer.myCasesLink')}
                </PillButton>
              </Link>
              {role === 'admin' && (
                <Link to="/admin">
                  <PillButton variant="black" size="sm">
                    {t('volunteer.adminLink')}
                  </PillButton>
                </Link>
              )}
            </div>
          </section>

          {liveAlertReportId && (
            <div
              role="status"
              className="rounded-2xl bg-[#FFF7CC] dark:bg-[#451A03] border border-[#FFD60A] p-4 flex flex-wrap items-center justify-between gap-3"
            >
              <div className="flex items-center gap-2.5 text-xs font-bold text-[#0F0F0F] dark:text-[#FCD34D]">
                <Bell size={16} aria-hidden="true" />
                <span>{t('volunteer.liveAlertTitle')}</span>
              </div>
              <Link to={`/cases/${liveAlertReportId}`}>
                <PillButton variant="yellow" size="sm">
                  <span>{t('volunteer.viewCase')}</span>
                  <ArrowRight size={14} aria-hidden="true" />
                </PillButton>
              </Link>
            </div>
          )}
          <section
            className="rounded-[30px] bg-white dark:bg-[#1C1C1C] border border-[#E5E5E5] dark:border-[#2E2E2E] p-6 sm:p-8 shadow-sm space-y-4"
            aria-labelledby="nearby-controls-heading"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2
                id="nearby-controls-heading"
                className="text-xl font-extrabold tracking-tight text-[#0F0F0F] dark:text-white"
              >
                {t('volunteer.queueHeading')}
              </h2>
              <PillButton
                type="button"
                variant="white"
                onClick={handleUseMyGps}
                disabled={isLocating}
              >
                <MapPin size={16} aria-hidden="true" />
                {isLocating ? t('report.locating') : t('report.useMyGps')}
              </PillButton>
            </div>

            {gpsError && (
              <div className="notice-box error" role="alert">
                <span>{gpsError}</span>
              </div>
            )}

            <form onSubmit={handleSearchSubmit} className="coord-grid">
              <div className="form-group">
                <label htmlFor="vol-lat">{t('report.latLabel')}</label>
                <input
                  id="vol-lat"
                  type="number"
                  step="any"
                  className="form-input"
                  value={centerLat}
                  onChange={(e) => setCenterLat(e.target.value)}
                />
              </div>

              <div className="form-group">
                <label htmlFor="vol-lng">{t('report.lngLabel')}</label>
                <input
                  id="vol-lng"
                  type="number"
                  step="any"
                  className="form-input"
                  value={centerLng}
                  onChange={(e) => setCenterLng(e.target.value)}
                />
              </div>

              <div className="form-group">
                <label htmlFor="vol-radius">{t('volunteer.radiusLabel')}</label>
                <input
                  id="vol-radius"
                  type="number"
                  min={1}
                  max={100}
                  className="form-input"
                  value={radiusKm}
                  onChange={(e) => setRadiusKm(e.target.value)}
                />
              </div>

              <div className="form-group" style={{ justifyContent: 'flex-end' }}>
                <PillButton
                  type="submit"
                  variant="yellow"
                  disabled={loadingQueue}
                >
                  <RefreshCw size={16} aria-hidden="true" />
                  {loadingQueue
                    ? t('volunteer.loadingQueue')
                    : t('volunteer.refreshQueue')}
                </PillButton>
              </div>
            </form>

            <div className="rounded-[24px] overflow-hidden border border-[#E5E5E5] dark:border-[#2E2E2E]">
              <LeafletMap
                center={parsedCenter}
                markers={markers}
                onMarkerClick={(markerId) => navigate(`/cases/${markerId}`)}
                ariaLabel={t('volunteer.mapAriaLabel')}
                height="320px"
              />
            </div>
          </section>

          <section
            className="rounded-[30px] bg-white dark:bg-[#1C1C1C] border border-[#E5E5E5] dark:border-[#2E2E2E] p-6 sm:p-8 shadow-sm space-y-4"
            aria-labelledby="nearby-list-heading"
          >
            <h2
              id="nearby-list-heading"
              className="text-xl font-extrabold tracking-tight text-[#0F0F0F] dark:text-white"
            >
              {t('volunteer.rankedCasesHeading')}
            </h2>

            {actionMessage && (
              <div className="notice-box info" role="status">
                <CheckCircle2 size={18} aria-hidden="true" />
                <span>{actionMessage}</span>
              </div>
            )}

            {queueError && (
              <div className="notice-box error" role="alert">
                <AlertTriangle size={18} aria-hidden="true" />
                <span>{queueError}</span>
              </div>
            )}

            {loadingQueue ? (
              <p role="status" className="text-sm text-[#5C5C5C] dark:text-[#A3A3A3]">
                {t('volunteer.loadingQueue')}
              </p>
            ) : reports.length === 0 ? (
              <EmptyState
                title={t('volunteer.emptyQueue')}
                description={t('volunteer.subtitle')}
              />
            ) : (
              <ul className="space-y-4" aria-label={t('volunteer.rankedCasesHeading')}>
                {reports.map((report) => {
                  const isPending = report.status === 'Pending';
                  const isAccepting = acceptingId === report.id;
                  return (
                    <li
                      key={report.id}
                      className="rounded-[24px] bg-[#FAFAFA] dark:bg-[#141414] border border-[#E5E5E5] dark:border-[#2E2E2E] p-5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <SeverityChip severity={getSeverityLevel(report.severity)} />
                          <strong className="text-base font-bold text-[#0F0F0F] dark:text-white">
                            {t(`report.conditions.${report.condition}`, {
                              defaultValue: report.condition,
                            })}
                            {report.species ? ` — ${report.species}` : ''}
                          </strong>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {report.escalated_at && (
                            <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-[#FEE2E2] text-[#991B1B] text-xs font-bold">
                              {t('volunteer.escalatedBadge')}
                            </span>
                          )}
                          <span className="inline-flex items-center px-3 py-1 rounded-full bg-[#0F0F0F] text-white dark:bg-white dark:text-[#0F0F0F] text-xs font-bold">
                            {report.status}
                          </span>
                          {report.is_ai_suggestion && (
                            <span className="inline-flex items-center px-3 py-1 rounded-full bg-[#FFD60A]/25 border border-[#FFD60A]/60 text-xs font-bold text-[#0F0F0F] dark:text-[#FFD60A]">
                              {t('report.aiBadge')} ·{' '}
                              {formatConfidence(report.ai_confidence)}
                            </span>
                          )}
                        </div>
                      </div>

                      {typeof report.ai_confidence === 'number' && (
                        <div className="mb-3 max-w-xs">
                          <ConfidenceBar
                            value={report.ai_confidence}
                            label={t('report.aiConfidence')}
                            badgeText={t('report.aiBadge')}
                          />
                        </div>
                      )}

                      {report.image_urls && report.image_urls.length > 0 && (
                        <div className="mb-3 overflow-hidden rounded-2xl border border-[#E5E5E5] dark:border-[#2E2E2E] max-w-sm">
                          <img
                            src={report.image_urls[0]}
                            alt={report.species || t('report.aiUnknown')}
                            className="w-full h-44 object-cover"
                            loading="lazy"
                          />
                        </div>
                      )}

                      {report.description && (
                        <p style={{ marginBottom: '0.5rem' }}>{report.description}</p>
                      )}

                      <div className="ai-metrics-grid" style={{ marginBottom: '0.75rem' }}>
                        <div className="ai-metric">
                          <span className="ai-metric-label">
                            {t('volunteer.priorityScoreLabel')}
                          </span>
                          <span className="ai-metric-value">
                            {typeof report.priority_score === 'number'
                              ? report.priority_score.toFixed(2)
                              : '—'}
                          </span>
                        </div>

                        <div className="ai-metric">
                          <span className="ai-metric-label">
                            {t('volunteer.distanceLabel')}
                          </span>
                          <span className="ai-metric-value">
                            {typeof report.distance_km === 'number'
                              ? `${report.distance_km.toFixed(2)} km`
                              : '—'}
                          </span>
                        </div>

                        <div className="ai-metric">
                          <span className="ai-metric-label">
                            {t('volunteer.exactCoordsLabel')}
                          </span>
                          <span className="ai-metric-value">
                            {report.exact_location.lat.toFixed(5)},{' '}
                            {report.exact_location.lng.toFixed(5)}
                          </span>
                        </div>
                      </div>

                      {report.address_label && (
                        <p className="field-hint" style={{ marginBottom: '0.6rem' }}>
                          {report.address_label}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-3 mt-3">
                        {isPending ? (
                          <SlideToAccept
                            label={
                              isAccepting
                                ? t('volunteer.accepting')
                                : t('volunteer.acceptRescue')
                            }
                            acceptedLabel={report.status}
                            disabled={isAccepting}
                            onAccept={() => handleAcceptRescue(report.id)}
                          />
                        ) : (
                          <PillButton type="button" variant="white" disabled>
                            {report.status}
                          </PillButton>
                        )}

                        <PillButton
                          type="button"
                          variant="white"
                          aria-expanded={expandedAiId === report.id}
                          onClick={() => handleToggleAiPanel(report)}
                        >
                          <SlidersHorizontal size={16} aria-hidden="true" />
                          {expandedAiId === report.id
                            ? t('volunteer.aiOverrideClose')
                            : t('volunteer.aiOverrideToggle')}
                        </PillButton>

                        <Link to={`/cases/${report.id}`}>
                          <PillButton type="button" variant="yellow" size="sm">
                            <span>{t('volunteer.openCaseDetail')}</span>
                            <ArrowRight size={15} aria-hidden="true" />
                          </PillButton>
                        </Link>
                      </div>

                      {(report.status === 'Accepted' ||
                        report.status === 'In Progress') && (
                        <div
                          className="phase5-panel"
                          role="group"
                          aria-label={t('volunteer.statusControlsLabel')}
                        >
                          <div className="form-group" style={{ marginBottom: '0.5rem' }}>
                            <label htmlFor={`status-note-${report.id}`}>
                              {t('volunteer.statusNoteLabel')}
                            </label>
                            <input
                              id={`status-note-${report.id}`}
                              type="text"
                              className="form-input"
                              value={statusNotes[report.id] ?? ''}
                              onChange={(e) =>
                                setStatusNotes((prev) => ({
                                  ...prev,
                                  [report.id]: e.target.value,
                                }))
                              }
                              placeholder={t('volunteer.statusNotePlaceholder')}
                              maxLength={500}
                            />
                          </div>
                          <div className="cta-row">
                            {report.status === 'Accepted' && (
                              <button
                                type="button"
                                className="btn btn-secondary"
                                disabled={updatingStatusId === report.id}
                                onClick={() =>
                                  void handleStatusUpdate(report.id, 'In Progress')
                                }
                              >
                                {updatingStatusId === report.id
                                  ? t('volunteer.updatingStatus')
                                  : t('volunteer.markInProgress')}
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn btn-primary"
                              disabled={updatingStatusId === report.id}
                              onClick={() =>
                                void handleStatusUpdate(report.id, 'Rescued')
                              }
                            >
                              {updatingStatusId === report.id
                                ? t('volunteer.updatingStatus')
                                : t('volunteer.markRescued')}
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary"
                              disabled={updatingStatusId === report.id}
                              onClick={() =>
                                void handleStatusUpdate(report.id, 'Cancelled')
                              }
                            >
                              {t('volunteer.markCancelled')}
                            </button>
                          </div>
                        </div>
                      )}

                      {expandedAiId === report.id && (
                        <div
                          className="phase5-panel"
                          role="region"
                          aria-label={t('volunteer.aiOverrideHeading')}
                        >
                          <strong style={{ display: 'block', marginBottom: '0.5rem' }}>
                            {t('volunteer.aiOverrideHeading')}
                          </strong>
                          <div className="coord-grid">
                            <div className="form-group">
                              <label htmlFor={`ai-field-${report.id}`}>
                                {t('volunteer.aiOverrideFieldLabel')}
                              </label>
                              <select
                                id={`ai-field-${report.id}`}
                                className="form-select"
                                value={aiField}
                                onChange={(e) =>
                                  handleAiFieldChange(
                                    report,
                                    e.target.value as AIFeedbackField,
                                  )
                                }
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
                              <label htmlFor={`ai-value-${report.id}`}>
                                {t('volunteer.aiOverrideValueLabel')}
                              </label>
                              {aiField === 'condition' ? (
                                <select
                                  id={`ai-value-${report.id}`}
                                  className="form-select"
                                  value={aiHumanValue}
                                  onChange={(e) => setAiHumanValue(e.target.value)}
                                >
                                  <option value="injured">
                                    {t('report.conditions.injured')}
                                  </option>
                                  <option value="sick">
                                    {t('report.conditions.sick')}
                                  </option>
                                  <option value="abandoned">
                                    {t('report.conditions.abandoned')}
                                  </option>
                                  <option value="needs_assistance">
                                    {t('report.conditions.needs_assistance')}
                                  </option>
                                </select>
                              ) : aiField === 'severity' ? (
                                <input
                                  id={`ai-value-${report.id}`}
                                  type="number"
                                  min={0}
                                  max={1}
                                  step="0.05"
                                  className="form-input"
                                  value={aiHumanValue}
                                  onChange={(e) => setAiHumanValue(e.target.value)}
                                  placeholder={t(
                                    'volunteer.aiOverrideSeverityPlaceholder',
                                  )}
                                />
                              ) : (
                                <input
                                  id={`ai-value-${report.id}`}
                                  type="text"
                                  className="form-input"
                                  value={aiHumanValue}
                                  onChange={(e) => setAiHumanValue(e.target.value)}
                                  placeholder={t(
                                    'volunteer.aiOverrideSpeciesPlaceholder',
                                  )}
                                />
                              )}
                            </div>
                          </div>

                          <div className="cta-row">
                            <button
                              type="button"
                              className="btn btn-primary"
                              disabled={submittingAiId === report.id}
                              onClick={() =>
                                void handleSubmitAiFeedback(report, false)
                              }
                            >
                              {submittingAiId === report.id
                                ? t('volunteer.aiOverrideSubmitting')
                                : t('volunteer.aiOverrideSubmit')}
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary"
                              disabled={submittingAiId === report.id}
                              onClick={() =>
                                void handleSubmitAiFeedback(report, true)
                              }
                            >
                              {t('volunteer.aiOverrideConfirm')}
                            </button>
                          </div>
                        </div>
                      )}

                      {report.duplicate_candidates &&
                        report.duplicate_candidates.length > 0 && (
                          <div
                            className="phase5-panel"
                            role="region"
                            aria-label={t('volunteer.duplicatesHeading')}
                          >
                            <strong
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '0.35rem',
                                marginBottom: '0.5rem',
                              }}
                            >
                              <GitMerge size={16} aria-hidden="true" />
                              {t('volunteer.duplicatesHeading')}
                            </strong>
                            <ul className="checklist">
                              {report.duplicate_candidates.map((cand) => {
                                const dupKey = `${report.id}:${cand.report_id}`;
                                const isProcessing = processingDupKey === dupKey;
                                return (
                                  <li
                                    key={cand.report_id}
                                    className="report-header-row"
                                  >
                                    <span className="field-hint">
                                      {t('volunteer.duplicateMatchInfo', {
                                        id: cand.report_id,
                                        similarity: Math.round(cand.similarity * 100),
                                        distance: Math.round(cand.distance_m),
                                      })}
                                    </span>
                                    <div className="cta-row">
                                      <button
                                        type="button"
                                        className="btn btn-primary"
                                        disabled={isProcessing}
                                        onClick={() =>
                                          void handleDuplicateAction(
                                            report.id,
                                            cand.report_id,
                                            'merge',
                                          )
                                        }
                                      >
                                        {isProcessing
                                          ? t('volunteer.processingDuplicate')
                                          : t('volunteer.mergeDuplicate')}
                                      </button>
                                      <button
                                        type="button"
                                        className="btn btn-secondary"
                                        disabled={isProcessing}
                                        onClick={() =>
                                          void handleDuplicateAction(
                                            report.id,
                                            cand.report_id,
                                            'unmerge',
                                          )
                                        }
                                      >
                                        {t('volunteer.unmergeDuplicate')}
                                      </button>
                                    </div>
                                  </li>
                                );
                              })}
                            </ul>
                          </div>
                        )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
