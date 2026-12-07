import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  ArrowLeft,
  MapPin,
  RefreshCw,
  Sparkles,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  PillButton,
  SeverityChip,
  Skeleton,
  StatusTimeline,
  type StatusTimelineStep,
} from '../components/ui';
import { LeafletMap } from '../components/LeafletMap';
import type { SeverityLevel } from '../design/tokens';
import { useAuth } from '../context/useAuth';
import { useRealtimeReports } from '../hooks/useRealtimeReports';
import {
  fetchReportById,
  type PublicReportSummary,
  type VolunteerReportDetail,
} from '../lib/api';

function getSeverityLevel(value: number | null | undefined): SeverityLevel {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'moderate';
  if (value >= 0.85) return 'critical';
  if (value >= 0.65) return 'high';
  if (value >= 0.35) return 'moderate';
  return 'low';
}

export function TrackReportPage() {
  const { id } = useParams<{ id: string }>();
  const { t, i18n } = useTranslation();
  const { session, user } = useAuth();
  const isBangla = i18n.language.startsWith('bn');

  const [report, setReport] = useState<
    PublicReportSummary | VolunteerReportDetail | null
  >(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const loadReport = useCallback(async () => {
    if (!id) {
      setErrorMsg(t('track.notFound'));
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await fetchReportById(id, session?.access_token);
      setReport(data);
    } catch (err) {
      setErrorMsg(
        err instanceof Error && err.message
          ? err.message
          : t('track.notFound'),
      );
    } finally {
      setLoading(false);
    }
  }, [id, session?.access_token, t]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  const realtime = useRealtimeReports({
    enabled: Boolean(id && isOnline),
    onReportChange: (payload) => {
      const nextRecord = payload.new as { id?: string; status?: string } | null;
      if (!id || !nextRecord || nextRecord.id !== id) return;
      const nextStatus =
        typeof nextRecord.status === 'string' ? nextRecord.status : undefined;
      setReport((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          status: nextStatus ?? prev.status,
        };
      });
    },
  });

  const timelineSteps: StatusTimelineStep[] = [
    { status: 'Pending', label: t('track.steps.pending') },
    { status: 'Accepted', label: t('track.steps.accepted') },
    { status: 'In Progress', label: t('track.steps.inProgress') },
    { status: 'Rescued', label: t('track.steps.rescued') },
  ];

  const connectionLabel = !isOnline
    ? t('track.liveOffline')
    : realtime.isLive
      ? t('track.liveConnected')
      : realtime.isConfigured
        ? t('track.liveReconnecting')
        : t('track.liveOffline');

  const summaryText = isBangla
    ? report?.condition_summary_bn || report?.condition_summary_en
    : report?.condition_summary_en || report?.condition_summary_bn;

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to={user ? '/my-reports' : '/map'}
          className="inline-flex items-center gap-2 text-sm font-semibold text-[#5C5C5C] hover:text-[#0F0F0F] dark:text-[#A3A3A3] dark:hover:text-white"
        >
          <ArrowLeft size={16} aria-hidden="true" />
          <span>{user ? t('track.backToReports') : t('nav.liveMap')}</span>
        </Link>

        <div
          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white dark:bg-[#1C1C1C] border border-[#E5E5E5] dark:border-[#2E2E2E] text-xs font-semibold"
          role="status"
          aria-live="polite"
        >
          {isOnline && realtime.isLive ? (
            <Wifi size={14} className="text-[#16A34A]" aria-hidden="true" />
          ) : (
            <WifiOff size={14} className="text-[#D97706]" aria-hidden="true" />
          )}
          <span>{connectionLabel}</span>
        </div>
      </div>

      <header className="space-y-1">
        <h1 className="heading-display text-3xl text-[#0F0F0F] dark:text-white">
          {t('track.title')}
        </h1>
        <p className="text-sm text-[#5C5C5C] dark:text-[#A3A3A3]">
          {t('track.subtitle')}
        </p>
      </header>

      {loading && (
        <div className="space-y-4" aria-label={t('track.loading')}>
          <Skeleton className="h-44 w-full rounded-[28px]" />
          <Skeleton className="h-32 w-full rounded-[28px]" />
        </div>
      )}

      {!loading && errorMsg && (
        <div className="rounded-[28px] bg-white dark:bg-[#1C1C1C] border border-[#E5E5E5] dark:border-[#2E2E2E] p-6 space-y-4">
          <div className="notice-box error" role="alert">
            <AlertCircle size={18} aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
          <PillButton variant="yellow" onClick={() => void loadReport()}>
            <RefreshCw size={16} aria-hidden="true" />
            <span>{t('track.retry')}</span>
          </PillButton>
        </div>
      )}

      {!loading && report && (
        <div className="space-y-5">
          <section className="rounded-[30px] bg-white dark:bg-[#1C1C1C] border border-[#E5E5E5] dark:border-[#2E2E2E] p-6 shadow-xs space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold text-[#5C5C5C] dark:text-[#A3A3A3]">
                  {t('report.latestStatusId', { id: report.id })}
                </p>
                <h2 className="text-xl font-extrabold text-[#0F0F0F] dark:text-white capitalize mt-0.5">
                  {(report.species || t('report.aiUnknown')) +
                    ' · ' +
                    t(`report.conditions.${report.condition}`, {
                      defaultValue: report.condition,
                    })}
                </h2>
              </div>

              <div className="flex items-center gap-2">
                <SeverityChip severity={getSeverityLevel(report.severity)} />
                <span className="inline-flex items-center px-3 py-1 rounded-full bg-[#0F0F0F] text-white dark:bg-white dark:text-[#0F0F0F] text-xs font-bold">
                  {report.status}
                </span>
              </div>
            </div>

            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#5C5C5C] dark:text-[#A3A3A3] mb-3">
                {t('track.statusHeading')}
              </h3>
              <StatusTimeline
                currentStatus={report.status}
                steps={timelineSteps}
                orientation="horizontal"
              />
            </div>

            <div className="overflow-hidden rounded-2xl border border-[#E5E5E5] dark:border-[#2E2E2E]">
              <LeafletMap
                variant="dark"
                center={report.coarse_location}
                zoom={14}
                activeMarkerId={report.id}
                markers={[
                  {
                    id: report.id,
                    lat: report.coarse_location.lat,
                    lng: report.coarse_location.lng,
                    title: report.species || t('report.aiUnknown'),
                    subtitle: report.address_label ?? undefined,
                    status: report.status,
                  },
                ]}
                height="240px"
                ariaLabel={t('map.mapAriaLabel')}
                className="!m-0 [&_.leaflet-map-container]:!rounded-none [&_.leaflet-map-container]:!border-0"
              />
            </div>

            <div className="rounded-2xl bg-[#F7F7F7] dark:bg-[#141414] p-4 flex items-start gap-3">
              <MapPin
                size={18}
                className="text-[#0F766E] mt-0.5 shrink-0"
                aria-hidden="true"
              />
              <div className="text-xs space-y-1">
                <p className="font-bold text-[#0F0F0F] dark:text-white">
                  {t('track.coarseAreaLabel')}
                </p>
                <p className="text-[#5C5C5C] dark:text-[#A3A3A3]">
                  {report.address_label
                    ? `${report.address_label} (${report.coarse_location.lat.toFixed(3)}, ${report.coarse_location.lng.toFixed(3)})`
                    : `${report.coarse_location.lat.toFixed(3)}, ${report.coarse_location.lng.toFixed(3)}`}
                </p>
                <p className="text-[11px] text-[#5C5C5C] dark:text-[#A3A3A3]">
                  {t('track.coarseAreaHint')}
                </p>
              </div>
            </div>
          </section>

          {(summaryText || report.description) && (
            <section className="rounded-[28px] bg-white dark:bg-[#1C1C1C] border border-[#E5E5E5] dark:border-[#2E2E2E] p-6 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-extrabold text-[#0F0F0F] dark:text-white flex items-center gap-2">
                  <Sparkles size={16} className="text-[#FFD60A]" aria-hidden="true" />
                  <span>{t('track.aiSummaryTitle')}</span>
                </h2>
                {report.is_ai_suggestion && (
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#FEF3C7] text-[#92400E] text-[11px] font-bold">
                    {t('report.aiBadge')}
                  </span>
                )}
              </div>
              {summaryText && (
                <p className="text-sm text-[#0F0F0F] dark:text-neutral-200">
                  {summaryText}
                </p>
              )}
              {report.description && (
                <p className="text-xs text-[#5C5C5C] dark:text-[#A3A3A3]">
                  {report.description}
                </p>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
