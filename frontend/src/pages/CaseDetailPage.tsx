import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  MapPin,
  Sparkles,
} from 'lucide-react';
import { LeafletMap, type LeafletMapMarker } from '../components/LeafletMap';
import {
  ConfidenceBar,
  PillButton,
  SeverityChip,
  Skeleton,
  SlideToAccept,
} from '../components/ui';
import type { SeverityLevel } from '../design/tokens';
import { useAuth } from '../context/useAuth';
import { useUiStore } from '../stores/uiStore';
import {
  acceptReport,
  ApiError,
  fetchReportById,
  submitAiFeedback,
  updateReportStatus,
  type AIFeedbackField,
  type PublicReportSummary,
  type ReportStatus,
  type VolunteerReportDetail,
} from '../lib/api';

function getSeverityLevel(value: number | null | undefined): SeverityLevel {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'moderate';
  if (value >= 0.85) return 'critical';
  if (value >= 0.65) return 'high';
  if (value >= 0.35) return 'moderate';
  return 'low';
}

export function CaseDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { t, i18n } = useTranslation();
  const { session, role } = useAuth();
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

  const [aiField, setAiField] = useState<AIFeedbackField>('species');
  const [aiHumanValue, setAiHumanValue] = useState('');
  const [savingFeedback, setSavingFeedback] = useState(false);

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
        err instanceof Error && err.message
          ? err.message
          : t('caseDetail.notFound'),
      );
    } finally {
      setLoading(false);
    }
  }, [id, session?.access_token, t]);

  useEffect(() => {
    void loadCase();
  }, [loadCase]);

  async function handleAccept() {
    if (!report) return;
    setActionErr(null);
    setActionMsg(null);
    try {
      await acceptReport(session?.access_token, report.id);
      setReport((prev) => (prev ? { ...prev, status: 'Accepted' } : prev));
      setActionMsg(t('caseDetail.acceptedSuccess'));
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

  const marker: LeafletMapMarker[] = report
    ? [
        {
          id: report.id,
          lat: report.exact_location.lat,
          lng: report.exact_location.lng,
          status: report.status,
          title: `${report.species ?? t('report.aiUnknown')} · ${report.condition}`,
          subtitle: report.address_label ?? undefined,
        },
      ]
    : [];

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <Link
        to={role === 'admin' ? '/admin' : '/volunteer'}
        className="inline-flex items-center gap-2 text-sm font-semibold text-[#5C5C5C] hover:text-[#0F0F0F] dark:text-[#A3A3A3] dark:hover:text-white"
      >
        <ArrowLeft size={16} aria-hidden="true" />
        <span>
          {role === 'admin'
            ? t('admin.backToAdmin')
            : t('caseDetail.backToQueue')}
        </span>
      </Link>

      {loading && (
        <div className="space-y-4" aria-label={t('caseDetail.loading')}>
          <Skeleton className="h-44 w-full rounded-[28px]" />
          <Skeleton className="h-64 w-full rounded-[28px]" />
        </div>
      )}

      {!loading && errorMsg && (
        <div className="notice-box error" role="alert">
          <AlertCircle size={18} aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      {!loading && report && (
        <div className="space-y-6">
          <header className="rounded-[30px] bg-white dark:bg-[#1C1C1C] border border-[#E5E5E5] dark:border-[#2E2E2E] p-6 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-mono text-[#5C5C5C] dark:text-[#A3A3A3]">
                  {report.id}
                </p>
                <h1 className="heading-display text-2xl sm:text-3xl text-[#0F0F0F] dark:text-white capitalize">
                  {(report.species || t('report.aiUnknown')) +
                    ' · ' +
                    t(`report.conditions.${report.condition}`, {
                      defaultValue: report.condition,
                    })}
                </h1>
              </div>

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
            </div>

            {report.description && (
              <p className="text-sm text-[#5C5C5C] dark:text-[#A3A3A3]">
                {report.description}
              </p>
            )}

            {report.image_urls && report.image_urls.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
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

            {isRescuer && report.status === 'Pending' && (
              <div className="pt-2">
                <SlideToAccept
                  label={t('caseDetail.slideToAccept')}
                  onAccept={() => void handleAccept()}
                />
              </div>
            )}
          </header>

          {/* AI Rescue Brief */}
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
                      className="px-3 py-1 rounded-full bg-[#F4F4F4] dark:bg-[#262626] text-xs font-semibold"
                    >
                      {item}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* Exact Location */}
          <section className="rounded-[28px] bg-white dark:bg-[#1C1C1C] border border-[#E5E5E5] dark:border-[#2E2E2E] p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-extrabold text-[#0F0F0F] dark:text-white flex items-center gap-2">
                <MapPin size={18} className="text-[#0F766E]" aria-hidden="true" />
                <span>{t('caseDetail.exactLocationHeading')}</span>
              </h2>
              <a
                href={`https://www.google.com/maps/search/?api=1&query=${report.exact_location.lat},${report.exact_location.lng}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0F766E] hover:underline"
              >
                <span>{t('caseDetail.openMaps')}</span>
                <ExternalLink size={13} aria-hidden="true" />
              </a>
            </div>

            <p className="text-xs font-mono text-[#5C5C5C] dark:text-[#A3A3A3]">
              {t('caseDetail.coordinatesLabel')}:{' '}
              {report.exact_location.lat.toFixed(5)},{' '}
              {report.exact_location.lng.toFixed(5)}
              {report.address_label ? ` · ${report.address_label}` : ''}
            </p>

            <div className="rounded-2xl overflow-hidden border border-[#E5E5E5] dark:border-[#2E2E2E]">
              <LeafletMap
                variant={theme === 'dark' ? 'dark' : 'light'}
                center={report.exact_location}
                markers={marker}
                selectedLocation={report.exact_location}
                height="240px"
                ariaLabel={t('volunteer.mapAriaLabel')}
              />
            </div>
          </section>

          {/* Status Progression (rescuer only, never admin) */}
          {isRescuer &&
            (report.status === 'Accepted' || report.status === 'In Progress') && (
            <section className="rounded-[28px] bg-white dark:bg-[#1C1C1C] border border-[#E5E5E5] dark:border-[#2E2E2E] p-6 space-y-4">
              <h2 className="text-base font-extrabold text-[#0F0F0F] dark:text-white">
                {t('caseDetail.statusHeading')}
              </h2>

              <input
                type="text"
                value={statusNote}
                onChange={(e) => setStatusNote(e.target.value)}
                placeholder={t('volunteer.statusNotePlaceholder')}
                aria-label={t('volunteer.statusNoteLabel')}
                className="form-input"
              />

              <div className="flex flex-wrap gap-2.5">
                {report.status === 'Accepted' && (
                  <PillButton
                    variant="yellow"
                    disabled={updatingStatus}
                    onClick={() => void handleStatusUpdate('In Progress')}
                  >
                    {t('volunteer.markInProgress')}
                  </PillButton>
                )}
                <PillButton
                  variant="black"
                  disabled={updatingStatus}
                  onClick={() => void handleStatusUpdate('Rescued')}
                >
                  {t('volunteer.markRescued')}
                </PillButton>
                <PillButton
                  variant="white"
                  disabled={updatingStatus}
                  onClick={() => void handleStatusUpdate('Cancelled')}
                >
                  {t('volunteer.markCancelled')}
                </PillButton>
              </div>
            </section>
          )}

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
    </div>
  );
}
