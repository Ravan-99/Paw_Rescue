import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { PillButton, SeverityChip, Skeleton } from '../components/ui';
import type { SeverityLevel } from '../design/tokens';
import { useAuth } from '../context/useAuth';
import { useRealtimeReports } from '../hooks/useRealtimeReports';
import {
  fetchAdminVolunteers,
  fetchPublicReports,
  verifyVolunteer,
  type PublicReportSummary,
  type VolunteerProfile,
} from '../lib/api';

function getSeverityLevel(value: number | null | undefined): SeverityLevel {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'moderate';
  if (value >= 0.85) return 'critical';
  if (value >= 0.65) return 'high';
  if (value >= 0.35) return 'moderate';
  return 'low';
}

export function AdminDashboardPage() {
  const { t } = useTranslation();
  const { session } = useAuth();

  const [volunteers, setVolunteers] = useState<VolunteerProfile[]>([]);
  const [reports, setReports] = useState<PublicReportSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [processingId, setProcessingId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [volRes, repRes] = await Promise.all([
        fetchAdminVolunteers(session?.access_token),
        fetchPublicReports(undefined, 1, 50),
      ]);
      setVolunteers(volRes.items ?? []);
      setReports(repRes.items ?? []);
    } catch (err) {
      setErrorMsg(
        err instanceof Error && err.message
          ? err.message
          : t('volunteer.loadErrorFallback'),
      );
    } finally {
      setLoading(false);
    }
  }, [session?.access_token, t]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useRealtimeReports({
    enabled: true,
    onReportChange: () => {
      void loadData();
    },
  });

  async function handleVerify(profileId: string, isVerified: boolean) {
    setProcessingId(profileId);
    setErrorMsg(null);
    setActionMsg(null);
    try {
      const res = await verifyVolunteer(
        session?.access_token,
        profileId,
        isVerified,
      );
      setVolunteers((prev) =>
        prev.map((v) =>
          v.id === profileId
            ? { ...v, ...(res.profile ?? {}), is_verified: isVerified }
            : v,
        ),
      );
      setActionMsg(t('admin.verifySuccess'));
    } catch (err) {
      setErrorMsg(
        err instanceof Error && err.message
          ? err.message
          : t('admin.verifyError'),
      );
    } finally {
      setProcessingId(null);
    }
  }

  const stats = useMemo(() => {
    const total = reports.length;
    const pending = reports.filter((r) => r.status === 'Pending').length;
    const active = reports.filter(
      (r) => r.status === 'Accepted' || r.status === 'In Progress',
    ).length;
    const rescued = reports.filter((r) => r.status === 'Rescued').length;
    return { total, pending, active, rescued };
  }, [reports]);

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#0F766E] mb-1">
            <ShieldCheck size={15} aria-hidden="true" />
            <span>{t('nav.adminHome')}</span>
          </div>
          <h1 className="heading-display text-3xl text-[#0F0F0F] dark:text-white">
            {t('admin.title')}
          </h1>
          <p className="text-sm text-[#5C5C5C] dark:text-[#A3A3A3] mt-1">
            {t('admin.subtitle')}
          </p>
        </div>

        <PillButton variant="white" size="sm" onClick={() => void loadData()}>
          <RefreshCw size={15} aria-hidden="true" />
          <span>{t('admin.refresh')}</span>
        </PillButton>
      </div>

      {/* Stats */}
      <section className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: t('admin.stats.total'), value: stats.total },
          { label: t('admin.stats.pending'), value: stats.pending },
          { label: t('admin.stats.active'), value: stats.active },
          { label: t('admin.stats.rescued'), value: stats.rescued },
        ].map((stat) => (
          <div
            key={stat.label}
            className="rounded-[24px] bg-white dark:bg-[#1C1C1C] border border-[#E5E5E5] dark:border-[#2E2E2E] p-4 shadow-xs"
          >
            <p className="text-xs font-semibold text-[#5C5C5C] dark:text-[#A3A3A3]">
              {stat.label}
            </p>
            <p className="text-2xl font-extrabold text-[#0F0F0F] dark:text-white mt-1 tabular-nums">
              {stat.value}
            </p>
          </div>
        ))}
      </section>

      {errorMsg && (
        <div className="notice-box error" role="alert">
          <AlertCircle size={18} aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      {actionMsg && (
        <div className="notice-box info" role="status">
          <CheckCircle2 size={18} aria-hidden="true" />
          <span>{actionMsg}</span>
        </div>
      )}

      {loading && (
        <div className="space-y-3" aria-label={t('admin.loading')}>
          <Skeleton className="h-32 w-full rounded-[24px]" />
          <Skeleton className="h-32 w-full rounded-[24px]" />
        </div>
      )}

      {!loading && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Volunteer Verification Queue */}
          <section
            aria-labelledby="admin-volunteers-heading"
            className="rounded-[28px] bg-white dark:bg-[#1C1C1C] border border-[#E5E5E5] dark:border-[#2E2E2E] p-6 space-y-4"
          >
            <h2
              id="admin-volunteers-heading"
              className="text-lg font-extrabold text-[#0F0F0F] dark:text-white"
            >
              {t('admin.queueHeading')}
            </h2>

            {volunteers.length === 0 ? (
              <p className="text-sm text-[#5C5C5C] dark:text-[#A3A3A3]">
                {t('admin.queueEmpty')}
              </p>
            ) : (
              <ul className="space-y-3">
                {volunteers.map((vol) => {
                  const busy = processingId === vol.id;
                  return (
                    <li
                      key={vol.id}
                      className="rounded-2xl bg-[#F7F7F7] dark:bg-[#141414] p-4 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <strong className="text-sm text-[#0F0F0F] dark:text-white">
                            {vol.full_name}
                          </strong>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                              vol.is_verified
                                ? 'bg-[#CCFBF1] text-[#0F766E]'
                                : 'bg-[#FEF3C7] text-[#92400E]'
                            }`}
                          >
                            {vol.is_verified
                              ? t('admin.verifiedBadge')
                              : t('admin.pendingBadge')}
                          </span>
                        </div>
                        <p className="text-xs text-[#5C5C5C] dark:text-[#A3A3A3]">
                          {vol.role}
                          {vol.area ? ` · ${vol.area}` : ''}
                          {vol.organization_name
                            ? ` · ${vol.organization_name}`
                            : ''}
                        </p>
                        {vol.proof_note && (
                          <p className="text-xs text-[#5C5C5C] dark:text-[#A3A3A3]">
                            {vol.proof_note}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <PillButton
                          variant="yellow"
                          size="sm"
                          disabled={busy || vol.is_verified === true}
                          onClick={() => void handleVerify(vol.id, true)}
                        >
                          <Check size={14} aria-hidden="true" />
                          <span>{t('admin.approve')}</span>
                        </PillButton>
                        <PillButton
                          variant="white"
                          size="sm"
                          disabled={busy || vol.is_verified === false}
                          onClick={() => void handleVerify(vol.id, false)}
                        >
                          <X size={14} aria-hidden="true" />
                          <span>{t('admin.reject')}</span>
                        </PillButton>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Live Cases Overview */}
          <section
            aria-labelledby="admin-cases-heading"
            className="rounded-[28px] bg-white dark:bg-[#1C1C1C] border border-[#E5E5E5] dark:border-[#2E2E2E] p-6 space-y-4"
          >
            <h2
              id="admin-cases-heading"
              className="text-lg font-extrabold text-[#0F0F0F] dark:text-white"
            >
              {t('admin.casesHeading')}
            </h2>

            {reports.length === 0 ? (
              <p className="text-sm text-[#5C5C5C] dark:text-[#A3A3A3]">
                {t('admin.casesEmpty')}
              </p>
            ) : (
              <ul className="space-y-3">
                {reports.slice(0, 10).map((rep) => (
                  <li
                    key={rep.id}
                    className="rounded-2xl bg-[#F7F7F7] dark:bg-[#141414] p-4 flex items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <SeverityChip severity={getSeverityLevel(rep.severity)} />
                        <span className="text-sm font-bold capitalize text-[#0F0F0F] dark:text-white">
                          {(rep.species || t('report.aiUnknown')) +
                            ' · ' +
                            rep.condition}
                        </span>
                      </div>
                      <p className="text-xs text-[#5C5C5C] dark:text-[#A3A3A3]">
                        {rep.status}
                        {rep.address_label ? ` · ${rep.address_label}` : ''}
                      </p>
                    </div>

                    <Link
                      to={`/cases/${rep.id}`}
                      className="inline-flex items-center gap-1 text-xs font-bold text-[#0F0F0F] dark:text-[#FFD60A] hover:underline shrink-0"
                    >
                      <span>{t('admin.openCase')}</span>
                      <ArrowRight size={14} aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
