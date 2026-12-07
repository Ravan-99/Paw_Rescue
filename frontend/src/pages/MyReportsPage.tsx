import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AlertCircle, ArrowRight, Camera, MapPin, RefreshCw } from 'lucide-react';
import {
  EmptyState,
  PillButton,
  SeverityChip,
  Skeleton,
} from '../components/ui';
import type { SeverityLevel } from '../design/tokens';
import { useAuth } from '../context/useAuth';
import { fetchMyReports, type PublicReportSummary } from '../lib/api';

function getSeverityLevel(value: number | null | undefined): SeverityLevel {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'moderate';
  if (value >= 0.85) return 'critical';
  if (value >= 0.65) return 'high';
  if (value >= 0.35) return 'moderate';
  return 'low';
}

export function MyReportsPage() {
  const { t } = useTranslation();
  const { session } = useAuth();
  const [reports, setReports] = useState<PublicReportSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadReports = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetchMyReports(session?.access_token);
      setReports(res.items ?? []);
    } catch (err) {
      setErrorMsg(
        err instanceof Error && err.message ? err.message : t('myReports.error'),
      );
    } finally {
      setLoading(false);
    }
  }, [session?.access_token, t]);

  useEffect(() => {
    void loadReports();
  }, [loadReports]);

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="heading-display text-3xl text-[#0F0F0F] dark:text-white">
            {t('myReports.title')}
          </h1>
          <p className="text-sm text-[#5C5C5C] dark:text-[#A3A3A3] mt-1">
            {t('myReports.subtitle')}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <PillButton variant="white" size="sm" onClick={() => void loadReports()}>
            <RefreshCw size={15} aria-hidden="true" />
            <span>{t('myReports.refresh')}</span>
          </PillButton>
          <Link to="/report">
            <PillButton variant="yellow" size="sm">
              <Camera size={15} aria-hidden="true" />
              <span>{t('nav.reportAnimal')}</span>
            </PillButton>
          </Link>
        </div>
      </div>

      {loading && (
        <div className="space-y-3" aria-label={t('myReports.loading')}>
          <Skeleton className="h-28 w-full rounded-[24px]" />
          <Skeleton className="h-28 w-full rounded-[24px]" />
        </div>
      )}

      {!loading && errorMsg && (
        <div className="notice-box error" role="alert">
          <AlertCircle size={18} aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      {!loading && !errorMsg && reports.length === 0 && (
        <EmptyState
          title={t('myReports.emptyTitle')}
          description={t('myReports.emptyBody')}
          action={
            <Link to="/report">
              <PillButton variant="yellow">{t('myReports.emptyCta')}</PillButton>
            </Link>
          }
        />
      )}

      {!loading && reports.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {reports.map((report) => (
            <article
              key={report.id}
              className="rounded-[26px] bg-white dark:bg-[#1C1C1C] border border-[#E5E5E5] dark:border-[#2E2E2E] p-5 shadow-xs flex flex-col justify-between gap-4"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <SeverityChip severity={getSeverityLevel(report.severity)} />
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#F4F4F4] dark:bg-[#262626] text-xs font-bold text-[#0F0F0F] dark:text-white">
                    {report.status}
                  </span>
                </div>

                <h2 className="text-base font-extrabold text-[#0F0F0F] dark:text-white capitalize">
                  {(report.species || t('report.aiUnknown')) +
                    ' · ' +
                    t(`report.conditions.${report.condition}`, {
                      defaultValue: report.condition,
                    })}
                </h2>

                <p className="text-xs text-[#5C5C5C] dark:text-[#A3A3A3] flex items-center gap-1.5">
                  <MapPin size={13} aria-hidden="true" />
                  <span>
                    {report.address_label ??
                      `${report.coarse_location.lat.toFixed(3)}, ${report.coarse_location.lng.toFixed(3)}`}
                  </span>
                </p>

                {report.description && (
                  <p className="text-xs text-[#5C5C5C] dark:text-[#A3A3A3] line-clamp-2">
                    {report.description}
                  </p>
                )}
              </div>

              <Link
                to={`/track/${report.id}`}
                className="inline-flex items-center justify-between w-full px-4 py-2.5 rounded-full bg-[#F7F7F7] dark:bg-[#262626] hover:bg-[#FFD60A] hover:text-[#0F0F0F] text-xs font-bold transition-colors"
              >
                <span>{t('myReports.trackButton')}</span>
                <ArrowRight size={14} aria-hidden="true" />
              </Link>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
