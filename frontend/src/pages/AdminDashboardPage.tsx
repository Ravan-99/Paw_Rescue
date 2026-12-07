import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  FileText,
  Mail,
  MapPin,
  Phone,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { PillButton, SeverityChip, Skeleton } from '../components/ui';
import type { SeverityLevel } from '../design/tokens';
import { useAuth } from '../context/useAuth';
import { useRealtimeReports } from '../hooks/useRealtimeReports';
import {
  fetchAdminVolunteers,
  fetchPublicReports,
  removeVolunteer,
  verifyVolunteer,
  type PublicReportSummary,
  type VolunteerProfile,
} from '../lib/api';

type QueueTab = 'all' | 'pending' | 'approved';

interface ConfirmTarget {
  volunteer: VolunteerProfile;
  action: 'reject' | 'remove';
}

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
  const [queueTab, setQueueTab] = useState<QueueTab>('all');
  const [reviewVolunteer, setReviewVolunteer] =
    useState<VolunteerProfile | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<ConfirmTarget | null>(
    null,
  );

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

  useEffect(() => {
    if (!reviewVolunteer && !confirmTarget) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        if (confirmTarget) {
          setConfirmTarget(null);
        } else if (reviewVolunteer) {
          setReviewVolunteer(null);
        }
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [reviewVolunteer, confirmTarget]);

  async function handleApprove(profileId: string) {
    setProcessingId(profileId);
    setErrorMsg(null);
    setActionMsg(null);
    try {
      const res = await verifyVolunteer(session?.access_token, profileId, true);
      setVolunteers((prev) =>
        prev.map((v) =>
          v.id === profileId
            ? { ...v, ...(res.profile ?? {}), is_verified: true }
            : v,
        ),
      );
      setReviewVolunteer(null);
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

  async function handleConfirmDestructive() {
    if (!confirmTarget) return;
    const { volunteer, action } = confirmTarget;
    setProcessingId(volunteer.id);
    setErrorMsg(null);
    setActionMsg(null);
    try {
      if (action === 'remove') {
        await removeVolunteer(session?.access_token, volunteer.id);
        setVolunteers((prev) => prev.filter((v) => v.id !== volunteer.id));
        setActionMsg(t('admin.removeSuccess'));
      } else {
        await verifyVolunteer(session?.access_token, volunteer.id, false);
        setVolunteers((prev) => prev.filter((v) => v.id !== volunteer.id));
        setActionMsg(t('admin.verifySuccess'));
      }
      setConfirmTarget(null);
      setReviewVolunteer(null);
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

  const queueCounts = useMemo(() => {
    const pending = volunteers.filter((v) => !v.is_verified).length;
    const approved = volunteers.filter((v) => v.is_verified === true).length;
    return { all: volunteers.length, pending, approved };
  }, [volunteers]);

  const filteredVolunteers = useMemo(() => {
    if (queueTab === 'pending') {
      return volunteers.filter((v) => !v.is_verified);
    }
    if (queueTab === 'approved') {
      return volunteers.filter((v) => v.is_verified === true);
    }
    return volunteers;
  }, [volunteers, queueTab]);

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
      <section id="stats" className="grid grid-cols-2 sm:grid-cols-4 gap-3">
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
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2
                id="admin-volunteers-heading"
                className="text-lg font-extrabold text-[#0F0F0F] dark:text-white"
              >
                {t('admin.queueHeading')}
              </h2>

              <div
                role="tablist"
                aria-label={t('admin.queueHeading')}
                className="inline-flex items-center gap-1 rounded-full bg-[#F4F4F4] dark:bg-[#141414] p-1"
              >
                {(
                  [
                    { id: 'all', label: `${t('admin.tabs.all')} (${queueCounts.all})` },
                    {
                      id: 'pending',
                      label: `${t('admin.tabs.pending')} (${queueCounts.pending})`,
                    },
                    {
                      id: 'approved',
                      label: `${t('admin.tabs.approved')} (${queueCounts.approved})`,
                    },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={queueTab === tab.id}
                    onClick={() => setQueueTab(tab.id)}
                    className={`px-3 py-1 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                      queueTab === tab.id
                        ? 'bg-[#0F0F0F] text-white dark:bg-[#FFD60A] dark:text-[#0F0F0F]'
                        : 'text-[#5C5C5C] hover:text-[#0F0F0F] dark:text-[#A3A3A3] dark:hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {filteredVolunteers.length === 0 ? (
              <p className="text-sm text-[#5C5C5C] dark:text-[#A3A3A3]">
                {t('admin.queueEmpty')}
              </p>
            ) : (
              <ul className="space-y-3">
                {filteredVolunteers.map((vol) => {
                  const busy = processingId === vol.id;
                  const isApproved = vol.is_verified === true;
                  return (
                    <li
                      key={vol.id}
                      className="rounded-2xl bg-[#F7F7F7] dark:bg-[#141414] border border-[#E5E5E5]/70 dark:border-[#2E2E2E] p-4 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <strong className="text-sm text-[#0F0F0F] dark:text-white">
                            {vol.full_name}
                          </strong>
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                              isApproved
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                : 'bg-[#FEF3C7] text-[#92400E]'
                            }`}
                          >
                            {isApproved ? (
                              <CheckCircle2 size={11} aria-hidden="true" />
                            ) : (
                              <Clock size={11} aria-hidden="true" />
                            )}
                            <span>
                              {isApproved
                                ? t('admin.verifiedBadge')
                                : t('admin.pendingBadge')}
                            </span>
                          </span>
                        </div>

                        <p className="text-xs text-[#5C5C5C] dark:text-[#A3A3A3] truncate">
                          {vol.email ? `${vol.email} · ` : ''}
                          {vol.role}
                          {vol.area ? ` · ${vol.area}` : ''}
                          {vol.organization_name
                            ? ` · ${vol.organization_name}`
                            : ''}
                        </p>

                        {vol.proof_note && (
                          <p className="text-xs text-[#0F0F0F] dark:text-neutral-300 line-clamp-2">
                            {vol.proof_note}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <PillButton
                          variant="white"
                          size="sm"
                          disabled={busy}
                          onClick={() => setReviewVolunteer(vol)}
                        >
                          <FileText size={14} aria-hidden="true" />
                          <span>{t('admin.reviewButton')}</span>
                        </PillButton>

                        {!isApproved ? (
                          <PillButton
                            variant="yellow"
                            size="sm"
                            disabled={busy}
                            onClick={() => setReviewVolunteer(vol)}
                          >
                            <Check size={14} aria-hidden="true" />
                            <span>{t('admin.approve')}</span>
                          </PillButton>
                        ) : (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              setConfirmTarget({
                                volunteer: vol,
                                action: 'remove',
                              })
                            }
                            aria-label={`${t('admin.removeButton')} ${vol.full_name}`}
                            className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-full border border-red-300 dark:border-red-800 bg-white dark:bg-[#1C1C1C] text-xs font-semibold text-[#DC2626] dark:text-[#F87171] hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer disabled:opacity-50"
                          >
                            <Trash2 size={13} aria-hidden="true" />
                            <span>{t('admin.removeButton')}</span>
                          </button>
                        )}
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

      {/* Review & Proof Verification Popup Modal */}
      {reviewVolunteer && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="review-volunteer-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
          onClick={() => setReviewVolunteer(null)}
        >
          <div
            className="w-full max-w-lg rounded-3xl bg-white dark:bg-[#1C1C1C] border border-[#E5E5E5] dark:border-[#2E2E2E] p-6 shadow-2xl space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2
                  id="review-volunteer-title"
                  className="text-xl font-extrabold text-[#0F0F0F] dark:text-white"
                >
                  {t('admin.reviewTitle')}
                </h2>
                <p className="text-xs text-[#5C5C5C] dark:text-[#A3A3A3] mt-0.5">
                  {reviewVolunteer.full_name} · {reviewVolunteer.role}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReviewVolunteer(null)}
                aria-label={t('admin.cancel')}
                className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-[#F4F4F4] dark:bg-[#262626] text-[#0F0F0F] dark:text-white cursor-pointer"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="rounded-2xl bg-[#F7F7F7] dark:bg-[#141414] p-3 flex items-start gap-2">
                <Mail size={15} className="text-[#5C5C5C] shrink-0 mt-0.5" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-[#5C5C5C] dark:text-[#A3A3A3]">{t('admin.emailLabel')}</p>
                  <p className="font-bold text-[#0F0F0F] dark:text-white truncate">
                    {reviewVolunteer.email || t('admin.notProvided')}
                  </p>
                </div>
              </div>

              <div className="rounded-2xl bg-[#F7F7F7] dark:bg-[#141414] p-3 flex items-start gap-2">
                <Phone size={15} className="text-[#5C5C5C] shrink-0 mt-0.5" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-[#5C5C5C] dark:text-[#A3A3A3]">{t('admin.phoneLabel')}</p>
                  <p className="font-bold text-[#0F0F0F] dark:text-white">
                    {reviewVolunteer.phone || t('admin.notProvided')}
                  </p>
                </div>
              </div>

              <div className="rounded-2xl bg-[#F7F7F7] dark:bg-[#141414] p-3 flex items-start gap-2">
                <MapPin size={15} className="text-[#5C5C5C] shrink-0 mt-0.5" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-[#5C5C5C] dark:text-[#A3A3A3]">{t('admin.areaLabel')}</p>
                  <p className="font-bold text-[#0F0F0F] dark:text-white">
                    {reviewVolunteer.area || t('admin.notProvided')}
                  </p>
                </div>
              </div>

              <div className="rounded-2xl bg-[#F7F7F7] dark:bg-[#141414] p-3 flex items-start gap-2">
                <Building2 size={15} className="text-[#5C5C5C] shrink-0 mt-0.5" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-[#5C5C5C] dark:text-[#A3A3A3]">{t('admin.orgLabel')}</p>
                  <p className="font-bold text-[#0F0F0F] dark:text-white">
                    {reviewVolunteer.organization_name || t('admin.notProvided')}
                  </p>
                </div>
              </div>
            </div>

            {/* Submitted Verification Proof / Experience Note */}
            <div className="rounded-2xl border border-[#FFD60A]/60 bg-[#FFF7CC]/50 dark:bg-[#FFD60A]/10 p-4 space-y-1.5">
              <p className="text-xs font-extrabold uppercase tracking-wider text-[#0F0F0F] dark:text-[#FFD60A]">
                {t('admin.proofLabel')}
              </p>
              <p className="text-sm text-[#0F0F0F] dark:text-neutral-200 leading-relaxed">
                {reviewVolunteer.proof_note || t('admin.noProof')}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
              {!reviewVolunteer.is_verified ? (
                <>
                  <button
                    type="button"
                    disabled={processingId === reviewVolunteer.id}
                    onClick={() =>
                      setConfirmTarget({
                        volunteer: reviewVolunteer,
                        action: 'reject',
                      })
                    }
                    className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-full border border-red-300 dark:border-red-800 text-xs font-bold text-[#DC2626] dark:text-[#F87171] hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                  >
                    <X size={15} aria-hidden="true" />
                    <span>{t('admin.reject')}</span>
                  </button>

                  <PillButton
                    variant="yellow"
                    disabled={processingId === reviewVolunteer.id}
                    onClick={() => void handleApprove(reviewVolunteer.id)}
                  >
                    <Check size={16} aria-hidden="true" />
                    <span>{t('admin.approve')}</span>
                  </PillButton>
                </>
              ) : (
                <>
                  <span className="mr-auto inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-xs font-bold">
                    <CheckCircle2 size={14} aria-hidden="true" />
                    <span>{t('admin.verifiedBadge')}</span>
                  </span>
                  <button
                    type="button"
                    disabled={processingId === reviewVolunteer.id}
                    onClick={() =>
                      setConfirmTarget({
                        volunteer: reviewVolunteer,
                        action: 'remove',
                      })
                    }
                    className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-full border border-red-300 dark:border-red-800 text-xs font-bold text-[#DC2626] dark:text-[#F87171] hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                  >
                    <Trash2 size={15} aria-hidden="true" />
                    <span>{t('admin.removeButton')}</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Alert Modal before Rejecting or Removing */}
      {confirmTarget && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="confirm-action-title"
          aria-describedby="confirm-action-desc"
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 backdrop-blur-xs p-4"
          onClick={() => setConfirmTarget(null)}
        >
          <div
            className="w-full max-w-md rounded-3xl bg-white dark:bg-[#1C1C1C] border border-red-200 dark:border-red-900/60 p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-red-100 dark:bg-red-950/60 text-[#DC2626] shrink-0">
                <AlertTriangle size={20} aria-hidden="true" />
              </div>
              <div>
                <h2
                  id="confirm-action-title"
                  className="text-lg font-extrabold text-[#0F0F0F] dark:text-white"
                >
                  {confirmTarget.action === 'remove'
                    ? t('admin.confirmRemoveTitle')
                    : t('admin.confirmRejectTitle')}
                </h2>
                <p
                  id="confirm-action-desc"
                  className="mt-1 text-sm text-[#5C5C5C] dark:text-[#A3A3A3]"
                >
                  {confirmTarget.action === 'remove'
                    ? t('admin.confirmRemoveDesc', {
                        name: confirmTarget.volunteer.full_name,
                      })
                    : t('admin.confirmRejectDesc', {
                        name: confirmTarget.volunteer.full_name,
                      })}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2.5 pt-2">
              <PillButton
                variant="white"
                disabled={processingId === confirmTarget.volunteer.id}
                onClick={() => setConfirmTarget(null)}
              >
                {t('admin.cancel')}
              </PillButton>
              <button
                type="button"
                disabled={processingId === confirmTarget.volunteer.id}
                onClick={() => void handleConfirmDestructive()}
                className="min-h-[44px] px-5 rounded-full bg-[#DC2626] hover:bg-[#B91C1C] text-white text-sm font-bold cursor-pointer disabled:opacity-60"
              >
                {confirmTarget.action === 'remove'
                  ? t('admin.confirmRemoveCta')
                  : t('admin.confirmRejectCta')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
