import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  CheckCircle2,
  GitMerge,
  HeartHandshake,
  Info,
  MapPin,
  RefreshCw,
  ShieldAlert,
  SlidersHorizontal,
  UserPlus,
} from 'lucide-react';
import { LeafletMap, type LeafletMapMarker } from '../components/LeafletMap';
import { useAuth } from '../context/useAuth';
import {
  acceptReport,
  confirmDuplicate,
  fetchNearbyReports,
  registerVolunteer,
  submitAiFeedback,
  updateReportStatus,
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

export function VolunteerDashboardPage() {
  const { t, i18n } = useTranslation();
  const { user, session, role, isVolunteerOrAbove } = useAuth();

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
    <div className="report-layout">
      <section className="card" aria-labelledby="volunteer-heading">
        <div className="report-header-row">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <div className="card-icon" aria-hidden="true" style={{ marginBottom: 0 }}>
              <HeartHandshake size={20} />
            </div>
            <div>
              <h1 id="volunteer-heading" style={{ margin: 0 }}>
                {t('volunteer.title')}
              </h1>
              <p>{t('volunteer.subtitle')}</p>
            </div>
          </div>
          <span className="pill-badge">{t('volunteer.signedInRole', { role })}</span>
        </div>

        <div className="notice-box info" role="note">
          <Info size={20} aria-hidden="true" />
          <span>{t('volunteer.aiDisclaimer')}</span>
        </div>

        {!isVolunteerOrAbove && (
          <div className="notice-box" role="region" aria-label={t('volunteer.roleNoticeTitle')}>
            <ShieldAlert size={20} aria-hidden="true" />
            <div>
              <strong>{t('volunteer.roleNoticeTitle')}</strong>
              <p>{t('volunteer.roleNoticeBody')}</p>
              {!user && (
                <div className="cta-row" style={{ marginTop: '0.75rem' }}>
                  <Link to="/auth" className="btn btn-primary">
                    {t('volunteer.signInCta')}
                  </Link>
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {!isVolunteerOrAbove ? (
        <section className="card" aria-labelledby="volunteer-register-heading">
          <h2 id="volunteer-register-heading">
            <UserPlus size={18} aria-hidden="true" /> {t('volunteer.registerHeading')}
          </h2>
          <p style={{ marginBottom: '1rem' }}>{t('volunteer.registerSubtitle')}</p>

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

            <button
              type="submit"
              className="btn btn-primary"
              disabled={isRegistering}
            >
              {isRegistering
                ? t('volunteer.registerSubmitting')
                : t('volunteer.registerSubmit')}
            </button>
          </form>
        </section>
      ) : (
        <>
          <section className="card" aria-labelledby="nearby-controls-heading">
            <div className="report-header-row">
              <h2 id="nearby-controls-heading">{t('volunteer.queueHeading')}</h2>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={handleUseMyGps}
                disabled={isLocating}
              >
                <MapPin size={16} aria-hidden="true" />
                {isLocating ? t('report.locating') : t('report.useMyGps')}
              </button>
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
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={loadingQueue}
                >
                  <RefreshCw size={16} aria-hidden="true" />
                  {loadingQueue
                    ? t('volunteer.loadingQueue')
                    : t('volunteer.refreshQueue')}
                </button>
              </div>
            </form>

            <LeafletMap
              center={parsedCenter}
              markers={markers}
              ariaLabel={t('volunteer.mapAriaLabel')}
              height="320px"
            />
          </section>

          <section className="card" aria-labelledby="nearby-list-heading">
            <h2 id="nearby-list-heading">{t('volunteer.rankedCasesHeading')}</h2>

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
              <p role="status">{t('volunteer.loadingQueue')}</p>
            ) : reports.length === 0 ? (
              <p>{t('volunteer.emptyQueue')}</p>
            ) : (
              <ul className="checklist" aria-label={t('volunteer.rankedCasesHeading')}>
                {reports.map((report) => {
                  const isPending = report.status === 'Pending';
                  const isAccepting = acceptingId === report.id;
                  return (
                    <li key={report.id} className="report-list-item">
                      <div className="report-header-row" style={{ marginBottom: '0.4rem' }}>
                        <strong>
                          {t(`report.conditions.${report.condition}`, {
                            defaultValue: report.condition,
                          })}
                          {report.species ? ` — ${report.species}` : ''}
                        </strong>
                        <div className="size-badges">
                          <span className="size-badge">{report.status}</span>
                          {report.is_ai_suggestion && (
                            <span className="pill-badge">
                              {t('report.aiBadge')} ·{' '}
                              {formatConfidence(report.ai_confidence)}
                            </span>
                          )}
                        </div>
                      </div>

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

                      <div className="cta-row" style={{ marginTop: '0.5rem' }}>
                        <button
                          type="button"
                          className="btn btn-primary"
                          disabled={!isPending || isAccepting}
                          onClick={() => void handleAcceptRescue(report.id)}
                        >
                          {isAccepting
                            ? t('volunteer.accepting')
                            : isPending
                              ? t('volunteer.acceptRescue')
                              : report.status}
                        </button>

                        <button
                          type="button"
                          className="btn btn-secondary"
                          aria-expanded={expandedAiId === report.id}
                          onClick={() => handleToggleAiPanel(report)}
                        >
                          <SlidersHorizontal size={16} aria-hidden="true" />
                          {expandedAiId === report.id
                            ? t('volunteer.aiOverrideClose')
                            : t('volunteer.aiOverrideToggle')}
                        </button>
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
