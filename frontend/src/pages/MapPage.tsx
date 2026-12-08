import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Activity,
  ArrowLeft,
  Clock,
  LocateFixed,
  MapPin,
  Navigation,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { LeafletMap, type LeafletMapMarker } from '../components/LeafletMap';
import {
  BottomSheet,
  CaseCard,
  Chip,
  PillButton,
  SeverityChip,
  Skeleton,
} from '../components/ui';
import type { SeverityLevel } from '../design/tokens';
import { useAuth } from '../context/useAuth';
import { useRealtimeReports } from '../hooks/useRealtimeReports';
import { useUiStore } from '../stores/uiStore';
import {
  acceptReport,
  ApiError,
  fetchNearbyReports,
  fetchPublicReports,
  fetchVolunteerAvailability,
  type GeoPoint,
  type PublicReportSummary,
  type ReportStatus,
  type VolunteerReportDetail,
} from '../lib/api';
import { haversineKm } from '../lib/routing';

type StatusFilter = 'ALL' | ReportStatus;
type SeverityFilter = 'ALL' | 'CRITICAL' | 'HIGH';
type SpeciesFilter = 'ALL' | 'dog' | 'cat' | 'bird' | 'other';

const DHAKA_DEFAULT_CENTER: GeoPoint = { lat: 23.8103, lng: 90.4125 };

const DEMO_MOCK_CASES: PublicReportSummary[] = [
  {
    id: 'demo-dhaka-01',
    species: 'Dog',
    condition: 'injured',
    severity: 0.92,
    ai_confidence: 0.94,
    is_ai_suggestion: true,
    description: 'Stray dog with hind-leg laceration resting near the lake footpath.',
    coarse_location: { lat: 23.7465, lng: 90.376 },
    address_label: 'Dhanmondi 27, Dhaka',
    status: 'Pending',
    image_urls: [],
    created_at: new Date(Date.now() - 8 * 60 * 1000).toISOString(),
  },
  {
    id: 'demo-dhaka-02',
    species: 'Cat',
    condition: 'sick',
    severity: 0.78,
    ai_confidence: 0.88,
    is_ai_suggestion: true,
    description: 'Kitten stuck inside a roadside storm grate near Banani bridge.',
    coarse_location: { lat: 23.7937, lng: 90.4066 },
    address_label: 'Banani Road 11, Dhaka',
    status: 'Pending',
    image_urls: [],
    created_at: new Date(Date.now() - 22 * 60 * 1000).toISOString(),
  },
  {
    id: 'demo-dhaka-03',
    species: 'Dog',
    condition: 'injured',
    severity: 0.56,
    ai_confidence: 0.82,
    is_ai_suggestion: true,
    description: 'Limping puppy curled beside a market stall, drinking water.',
    coarse_location: { lat: 23.8759, lng: 90.3795 },
    address_label: 'Uttara Sector 7, Dhaka',
    status: 'Accepted',
    image_urls: [],
    created_at: new Date(Date.now() - 48 * 60 * 1000).toISOString(),
  },
];

function getSeverityLevel(value: number | null | undefined): SeverityLevel {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'moderate';
  if (value >= 0.85) return 'critical';
  if (value >= 0.65) return 'high';
  if (value >= 0.35) return 'moderate';
  return 'low';
}

function getMarkerPinColor(report: PublicReportSummary): string {
  const level = getSeverityLevel(report.severity);
  switch (level) {
    case 'critical':
      return '#DC2626';
    case 'high':
      return '#EA580C';
    case 'moderate':
      return '#F59E0B';
    case 'low':
      return '#16A34A';
  }
}

function computePriorityWeight(
  report: PublicReportSummary | VolunteerReportDetail,
  userPoint: GeoPoint,
): number {
  const statusWeight =
    report.status === 'Pending'
      ? 200
      : report.status === 'Accepted'
        ? 80
        : report.status === 'In Progress'
          ? 60
          : 0;
  const severityWeight = (report.severity ?? 0.5) * 100;
  const ageMin = Math.max(
    0,
    (Date.now() - Date.parse(report.created_at || new Date().toISOString())) / 60000,
  );
  const ageWeight = Math.min(40, ageMin * 0.5);
  const distKm =
    'distance_km' in report && typeof report.distance_km === 'number'
      ? report.distance_km
      : haversineKm(userPoint, report.coarse_location);
  const proximityPenalty = Math.min(45, distKm * 3);
  return statusWeight + severityWeight + ageWeight - proximityPenalty;
}

export function MapPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { session, role } = useAuth();
  const theme = useUiStore((s) => s.theme);
  const [isVerifiedRescuer, setIsVerifiedRescuer] = useState(false);

  useEffect(() => {
    let active = true;
    if ((role !== 'volunteer' && role !== 'organization') || !session?.access_token) {
      setIsVerifiedRescuer(false);
      return;
    }
    void fetchVolunteerAvailability(session.access_token)
      .then((res) => {
        if (active) setIsVerifiedRescuer(Boolean(res.profile?.is_verified));
      })
      .catch(() => {
        if (active) setIsVerifiedRescuer(false);
      });
    return () => {
      active = false;
    };
  }, [role, session?.access_token]);

  const [reports, setReports] = useState<(PublicReportSummary | VolunteerReportDetail)[]>([]);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [severityFilter, setSeverityFilter] = useState<SeverityFilter>('ALL');
  const [speciesFilter, setSpeciesFilter] = useState<SpeciesFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mapCenter, setMapCenter] = useState<GeoPoint>(DHAKA_DEFAULT_CENTER);
  const [userGpsLocation, setUserGpsLocation] = useState<GeoPoint | null>(null);
  const [loading, setLoading] = useState(true);
  const [isDemoMode, setIsDemoMode] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [acceptingId, setAcceptingId] = useState<string | null>(null);
  const [takenErrorMsg, setTakenErrorMsg] = useState<string | null>(null);
  const loadSeqRef = useRef(0);

  const loadReports = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    try {
      let items: (PublicReportSummary | VolunteerReportDetail)[] = [];
      if (isVerifiedRescuer && session?.access_token) {
        const res = await fetchNearbyReports(
          session.access_token,
          userGpsLocation?.lat ?? DHAKA_DEFAULT_CENTER.lat,
          userGpsLocation?.lng ?? DHAKA_DEFAULT_CENTER.lng,
          50,
        );
        items =
          statusFilter === 'ALL'
            ? res.items
            : res.items.filter((item) => item.status === statusFilter);
      } else {
        const res = await fetchPublicReports(
          statusFilter === 'ALL' ? undefined : statusFilter,
          1,
          50,
        );
        items = res.items;
      }

      if (seq !== loadSeqRef.current) return;
      if (items.length === 0 && statusFilter === 'ALL') {
        setReports(DEMO_MOCK_CASES);
        setIsDemoMode(true);
        setSelectedId((prev) => prev ?? DEMO_MOCK_CASES[0].id);
      } else {
        setReports(items);
        setIsDemoMode(false);
        setSelectedId((prev) =>
          prev && items.some((r) => r.id === prev) ? prev : items[0]?.id ?? null,
        );
      }
    } catch {
      if (seq !== loadSeqRef.current) return;
      const filteredMock =
        statusFilter === 'ALL'
          ? DEMO_MOCK_CASES
          : DEMO_MOCK_CASES.filter((item) => item.status === statusFilter);
      setReports(filteredMock);
      setIsDemoMode(true);
      setSelectedId((prev) =>
        prev && filteredMock.some((r) => r.id === prev)
          ? prev
          : filteredMock[0]?.id ?? null,
      );
    } finally {
      if (seq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, [isVerifiedRescuer, session?.access_token, statusFilter, userGpsLocation?.lat, userGpsLocation?.lng]);

  useEffect(() => {
    void loadReports();
  }, [loadReports]);

  useEffect(() => {
    if (!('geolocation' in navigator)) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const gps = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        setUserGpsLocation(gps);
        setMapCenter(gps);
      },
      () => {},
      { enableHighAccuracy: false, timeout: 6000 },
    );
  }, []);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);

  const { isLive, isConfigured: isConnecting } = useRealtimeReports({
    onReportChange: () => {
      void loadReports();
    },
  });

  const referencePoint = userGpsLocation ?? DHAKA_DEFAULT_CENTER;

  const filteredReports = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return reports
      .filter((r) => {
        if (severityFilter === 'CRITICAL') {
          if (typeof r.severity !== 'number' || r.severity < 0.85) return false;
        } else if (severityFilter === 'HIGH') {
          if (typeof r.severity !== 'number' || r.severity < 0.65) return false;
        }

        if (speciesFilter !== 'ALL') {
          const sp = (r.species ?? '').toLowerCase();
          if (speciesFilter === 'other') {
            if (sp.includes('dog') || sp.includes('cat') || sp.includes('bird')) return false;
          } else if (!sp.includes(speciesFilter)) {
            return false;
          }
        }

        if (q) {
          const haystack = `${r.species ?? ''} ${r.condition} ${r.address_label ?? ''} ${r.description ?? ''}`.toLowerCase();
          if (!haystack.includes(q)) return false;
        }
        return true;
      })
      .sort(
        (a, b) =>
          computePriorityWeight(b, referencePoint) -
          computePriorityWeight(a, referencePoint),
      );
  }, [referencePoint, reports, searchQuery, severityFilter, speciesFilter]);

  const activeReport = useMemo(() => {
    return (
      filteredReports.find((r) => r.id === selectedId) ??
      filteredReports[0] ??
      null
    );
  }, [filteredReports, selectedId]);

  const getPinLocation = useCallback(
    (r: PublicReportSummary | VolunteerReportDetail): GeoPoint => {
      if (isVerifiedRescuer && 'exact_location' in r && r.exact_location) {
        return r.exact_location;
      }
      return r.coarse_location;
    },
    [isVerifiedRescuer],
  );

  // Privacy: live map NEVER displays volunteer live locations; only coarse case circles (or exact pin for verified rescuers)
  const markers: LeafletMapMarker[] = useMemo(
    () =>
      filteredReports.map((r) => {
        const pin = getPinLocation(r);
        const ageMinutes = Math.max(
          0,
          (nowMs - Date.parse(r.created_at || new Date().toISOString())) / 60000,
        );
        const conditionLabel = t(`report.conditions.${r.condition}`, {
          defaultValue: r.condition,
        });
        return {
          id: r.id,
          lat: pin.lat,
          lng: pin.lng,
          title: r.species ? `${r.species} · ${conditionLabel}` : conditionLabel,
          subtitle: r.address_label ?? r.status,
          status: r.status,
          severity: r.severity,
          species: r.species,
          color: getMarkerPinColor(r),
          isCoarse: !isVerifiedRescuer,
          isPulsing:
            r.status === 'Pending' &&
            ((typeof r.severity === 'number' && r.severity >= 0.85) || ageMinutes < 15),
          coarseRadiusMeters: 380,
        };
      }),
    [filteredReports, getPinLocation, isVerifiedRescuer, nowMs, t],
  );

  const selectAndFlyTo = useCallback(
    (report: PublicReportSummary | VolunteerReportDetail) => {
      setSelectedId(report.id);
      setTakenErrorMsg(null);
      setMapCenter(getPinLocation(report));
    },
    [getPinLocation],
  );

  const handleAcceptCase = async (reportId: string) => {
    if (!session?.access_token || !isVerifiedRescuer) return;
    setAcceptingId(reportId);
    setTakenErrorMsg(null);
    try {
      await acceptReport(session.access_token, reportId);
      void navigate(`/cases/${reportId}`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        setTakenErrorMsg(t('map.takenFeedback'));
        void loadReports();
      } else {
        setTakenErrorMsg(
          err instanceof Error && err.message ? err.message : t('map.takenFeedback'),
        );
      }
    } finally {
      setAcceptingId(null);
    }
  };

  const activeDistanceKm = useMemo(() => {
    if (!activeReport) return null;
    if ('distance_km' in activeReport && typeof activeReport.distance_km === 'number') {
      return activeReport.distance_km;
    }
    return haversineKm(referencePoint, getPinLocation(activeReport));
  }, [activeReport, getPinLocation, referencePoint]);

  const activeWaitingText = useMemo(() => {
    if (!activeReport) return '—';
    const createdMs = Date.parse(activeReport.created_at);
    if (Number.isNaN(createdMs)) return '—';
    const mins = Math.max(1, Math.round((nowMs - createdMs) / 60000));
    if (mins < 60) return t('map.waitingMinutes', { count: mins });
    return t('map.waitingHours', { count: Math.round(mins / 60) });
  }, [activeReport, nowMs, t]);

  const statusChips: Array<{ value: StatusFilter; label: string }> = [
    { value: 'ALL', label: t('map.filters.all') },
    { value: 'Pending', label: t('map.filters.pending') },
    { value: 'Accepted', label: t('map.filters.accepted') },
    { value: 'In Progress', label: t('map.filters.inProgress') },
    { value: 'Rescued', label: t('map.filters.rescued') },
  ];

  return (
    <div className="relative w-full min-h-[calc(100dvh-4.5rem)] overflow-hidden bg-[#F4F4F4] dark:bg-[#0F0F0F]">
      {/* Full-bleed Map Canvas */}
      <div className="absolute inset-0 z-0">
        <LeafletMap
          variant={theme}
          center={mapCenter}
          zoom={13}
          height="calc(100dvh - 4.5rem)"
          className="!m-0"
          markers={markers}
          activeMarkerId={activeReport?.id ?? null}
          userLocation={userGpsLocation}
          clusterMarkers
          onMarkerClick={(id) => {
            const match = filteredReports.find((r) => r.id === id);
            if (match) {
              selectAndFlyTo(match);
            }
          }}
          ariaLabel={t('map.mapAriaLabel')}
        />
      </div>

      {/* Top Floating Search & Multi-Facet Filter Bar */}
      <div className="pointer-events-none relative z-20 mx-auto max-w-7xl px-3 pt-3 sm:px-6 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="pointer-events-auto flex items-center gap-2">
            <Link
              to="/"
              aria-label={t('map.backLabel')}
              className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-white/95 dark:bg-[#1C1C1C]/95 backdrop-blur-md border border-[#E5E5E5] dark:border-[#2E2E2E] text-[#0F0F0F] dark:text-white shadow-md hover:bg-[#F4F4F4]"
            >
              <ArrowLeft size={18} aria-hidden="true" />
            </Link>

            <div className="relative flex items-center rounded-full bg-white/95 dark:bg-[#1C1C1C]/95 backdrop-blur-md border border-[#E5E5E5] dark:border-[#2E2E2E] px-3.5 min-h-[44px] w-56 sm:w-72 shadow-md">
              <Search size={15} className="text-[#5C5C5C] shrink-0 mr-2" aria-hidden="true" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('map.searchPlaceholder')}
                aria-label={t('map.searchPlaceholder')}
                className="w-full bg-transparent text-xs font-semibold text-[#0F0F0F] dark:text-white focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label={t('common.clear', { defaultValue: 'Clear search' })}
                  className="ml-1 text-[#5C5C5C] hover:text-[#0F0F0F] cursor-pointer"
                >
                  <X size={14} />
                </button>
              )}
            </div>
          </div>

          <div className="pointer-events-auto flex items-center gap-2">
            <div
              role="status"
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-white/95 dark:bg-[#1C1C1C]/95 backdrop-blur-md border border-[#E5E5E5] dark:border-[#2E2E2E] px-3.5 text-xs font-semibold text-[#0F0F0F] dark:text-white shadow-md"
            >
              {isLive ? (
                <>
                  <Wifi size={13} className="text-[#16A34A]" aria-hidden="true" />
                  <span>{t('map.realtimeLive')}</span>
                </>
              ) : isConnecting ? (
                <>
                  <Activity size={13} className="text-[#F59E0B]" aria-hidden="true" />
                  <span>{t('map.realtimeConnecting')}</span>
                </>
              ) : (
                <>
                  <WifiOff size={13} className="text-[#5C5C5C]" aria-hidden="true" />
                  <span>{t('map.realtimeOffline')}</span>
                </>
              )}
            </div>

            {userGpsLocation && (
              <button
                type="button"
                onClick={() => setMapCenter(userGpsLocation)}
                aria-label={t('map.locateMe')}
                className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/95 dark:bg-[#1C1C1C]/95 backdrop-blur-md border border-[#E5E5E5] dark:border-[#2E2E2E] text-[#0F0F0F] dark:text-white shadow-md hover:bg-[#F4F4F4] cursor-pointer"
              >
                <LocateFixed size={15} aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              onClick={() => void loadReports()}
              aria-label={t('map.refresh')}
              className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-white/95 dark:bg-[#1C1C1C]/95 backdrop-blur-md border border-[#E5E5E5] dark:border-[#2E2E2E] text-[#0F0F0F] dark:text-white shadow-md hover:bg-[#F4F4F4] cursor-pointer"
            >
              <RefreshCw size={15} className={loading ? 'animate-spin' : ''} aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Status, Severity & Species Chips */}
        <div
          role="group"
          aria-label={t('map.filterGroupLabel')}
          className="pointer-events-auto flex items-center gap-1.5 overflow-x-auto lg:flex-wrap lg:pr-[370px] pb-1 no-scrollbar"
        >
          {statusChips.map((chip) => (
            <Chip
              key={chip.value}
              active={statusFilter === chip.value}
              onClick={() => setStatusFilter(chip.value)}
            >
              {chip.label}
            </Chip>
          ))}
          <span className="mx-1 h-5 w-px bg-[#D4D4D4] dark:bg-[#3A3A3A] shrink-0" />
          {(
            [
              { value: 'ALL', label: t('map.severityFilters.all') },
              { value: 'CRITICAL', label: t('map.severityFilters.critical') },
              { value: 'HIGH', label: t('map.severityFilters.high') },
            ] as const
          ).map((chip) => (
            <Chip
              key={`sev-${chip.value}`}
              active={severityFilter === chip.value}
              onClick={() => setSeverityFilter(chip.value)}
            >
              {chip.label}
            </Chip>
          ))}
          <span className="mx-1 h-5 w-px bg-[#D4D4D4] dark:bg-[#3A3A3A] shrink-0" />
          {(
            [
              { value: 'ALL', label: t('map.speciesFilters.all') },
              { value: 'dog', label: t('map.speciesFilters.dog') },
              { value: 'cat', label: t('map.speciesFilters.cat') },
              { value: 'bird', label: t('map.speciesFilters.bird') },
            ] as const
          ).map((chip) => (
            <Chip
              key={`sp-${chip.value}`}
              active={speciesFilter === chip.value}
              onClick={() => setSpeciesFilter(chip.value)}
            >
              {chip.label}
            </Chip>
          ))}
        </div>

        <div className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full bg-white/90 dark:bg-[#1C1C1C]/90 backdrop-blur-md border border-[#E5E5E5] dark:border-[#2E2E2E] px-3 py-1 text-[11px] font-semibold text-[#5C5C5C] dark:text-[#D4D4D4] shadow-xs">
          <ShieldCheck size={13} className="text-[#0F766E] shrink-0" aria-hidden="true" />
          <span>{t('map.privacyNotice')}</span>
        </div>
      </div>

      {/* Desktop Side Panel (priority-ordered live list) */}
      <aside
        aria-label={t('map.listAriaLabel')}
        className="hidden lg:flex lg:flex-col fixed right-6 top-44 bottom-6 w-[350px] z-20 rounded-[30px] bg-white/95 dark:bg-[#1C1C1C]/95 backdrop-blur-xl border border-[#E5E5E5] dark:border-[#2E2E2E] shadow-2xl overflow-hidden"
      >
        <div className="px-4 py-3.5 border-b border-[#F4F4F4] dark:border-[#262626] flex items-center justify-between">
          <div>
            <h2 className="text-sm font-extrabold text-[#0F0F0F] dark:text-white">
              {t('map.listHeading')}
            </h2>
            <p className="text-[11px] text-[#5C5C5C] dark:text-[#A3A3A3]">
              {t('map.totalCount', { count: filteredReports.length })}
            </p>
          </div>
          {isDemoMode && (
            <span className="rounded-full bg-[#FFF7CC] border border-[#FFD60A] px-2.5 py-0.5 text-[11px] font-bold text-[#0F0F0F]">
              {t('map.demoBadge')}
            </span>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
          {filteredReports.length === 0 ? (
            <p className="text-xs text-[#5C5C5C] dark:text-[#A3A3A3] p-4 text-center">
              {t('map.emptyList')}
            </p>
          ) : (
            filteredReports.map((item) => (
              <CaseCard
                key={item.id}
                title={`${item.species || t('report.aiUnknown')} · ${t(`report.conditions.${item.condition}`, { defaultValue: item.condition })}`}
                location={item.address_label ?? 'Dhaka'}
                timeAgo={item.status}
                severity={getSeverityLevel(item.severity)}
                distanceLabel={
                  typeof ('distance_km' in item && item.distance_km) === 'number'
                    ? `${(item as VolunteerReportDetail).distance_km!.toFixed(1)} km`
                    : `${haversineKm(referencePoint, getPinLocation(item)).toFixed(1)} km`
                }
                onOpen={() => selectAndFlyTo(item)}
                className={
                  activeReport?.id === item.id ? 'ring-2 ring-[#FFD60A]' : ''
                }
              />
            ))
          )}
        </div>
      </aside>

      {/* Active Case Floating Card (docked cleanly above mobile FloatingBottomNav) */}
      <div className="pointer-events-none fixed inset-x-3 bottom-[86px] md:static md:relative z-20 mx-auto max-w-md md:px-3 md:pb-6 md:mt-[30vh] lg:mx-0 lg:ml-6 lg:mt-[30vh]">
        <div className="pointer-events-auto rounded-[30px] bg-white/98 dark:bg-[#1C1C1C]/98 backdrop-blur-xl border border-[#E5E5E5] dark:border-[#2E2E2E] p-4.5 shadow-2xl space-y-3.5">
          {takenErrorMsg && (
            <div className="notice-box error" role="alert">
              <span>{takenErrorMsg}</span>
            </div>
          )}

          {loading ? (
            <div className="space-y-2.5">
              <Skeleton className="h-5 w-2/3" />
              <Skeleton className="h-14 w-full rounded-2xl" />
            </div>
          ) : activeReport ? (
            <>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 mb-1">
                    <SeverityChip severity={getSeverityLevel(activeReport.severity)} />
                    <span className="rounded-full bg-[#F4F4F4] dark:bg-[#262626] px-2.5 py-0.5 text-[11px] font-bold text-[#0F0F0F] dark:text-white">
                      {activeReport.status}
                    </span>
                  </div>
                  <h2 className="heading-display text-lg text-[#0F0F0F] dark:text-white truncate capitalize">
                    {activeReport.species || t('report.aiUnknown')} ·{' '}
                    {t(`report.conditions.${activeReport.condition}`, {
                      defaultValue: activeReport.condition,
                    })}
                  </h2>
                  <p className="text-xs text-[#5C5C5C] dark:text-[#A3A3A3] flex items-center gap-1">
                    <ShieldCheck size={12} className="text-[#0F766E] shrink-0" />
                    <span>
                      {isVerifiedRescuer
                        ? t('map.exactPinTag')
                        : t('map.coarseAreaTag')}
                    </span>
                  </p>
                </div>

                {activeReport.is_ai_suggestion && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#FFF7CC] px-2.5 py-1 text-[11px] font-bold text-[#0F0F0F] shrink-0">
                    <Sparkles size={11} aria-hidden="true" />
                    {t('report.aiBadge')}
                  </span>
                )}
              </div>

              {activeReport.description && (
                <p className="text-xs text-[#5C5C5C] dark:text-[#D4D4D4] line-clamp-2">
                  {activeReport.description}
                </p>
              )}

              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-2xl bg-[#F4F4F4] dark:bg-[#262626] p-2.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-[#5C5C5C] dark:text-[#A3A3A3] flex items-center gap-1">
                    <MapPin size={11} aria-hidden="true" />
                    {t('map.locationTile')}
                  </p>
                  <p className="text-xs font-bold text-[#0F0F0F] dark:text-white truncate mt-0.5">
                    {activeReport.address_label ?? 'Dhaka'}
                  </p>
                  <p className="text-[10px] font-mono text-[#5C5C5C] dark:text-[#A3A3A3] tabular-nums">
                    {activeReport.coarse_location.lat.toFixed(3)},{' '}
                    {activeReport.coarse_location.lng.toFixed(3)}
                  </p>
                </div>

                <div className="rounded-2xl bg-[#F4F4F4] dark:bg-[#262626] p-2.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-[#5C5C5C] dark:text-[#A3A3A3] flex items-center gap-1">
                    <Navigation size={11} aria-hidden="true" />
                    {t('map.distanceTile')}
                  </p>
                  <p className="text-xs font-bold text-[#0F0F0F] dark:text-white mt-0.5 tabular-nums">
                    {activeDistanceKm !== null ? `${activeDistanceKm.toFixed(1)} km` : '—'}
                  </p>
                </div>

                <div className="rounded-2xl bg-[#F4F4F4] dark:bg-[#262626] p-2.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-[#5C5C5C] dark:text-[#A3A3A3] flex items-center gap-1">
                    <Clock size={11} aria-hidden="true" />
                    {t('map.waitingTile')}
                  </p>
                  <p className="text-xs font-bold text-[#0F0F0F] dark:text-white mt-0.5 tabular-nums">
                    {activeWaitingText}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                {isVerifiedRescuer && activeReport.status === 'Pending' && !isDemoMode ? (
                  <PillButton
                    variant="yellow"
                    size="md"
                    disabled={acceptingId === activeReport.id}
                    onClick={() => void handleAcceptCase(activeReport.id)}
                    className="flex-1"
                  >
                    {t('map.acceptCase')}
                  </PillButton>
                ) : (
                  <Link
                    to={
                      isDemoMode
                        ? '/report'
                        : isVerifiedRescuer
                          ? `/cases/${activeReport.id}`
                          : `/track/${activeReport.id}`
                    }
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-full bg-[#FFD60A] hover:bg-[#EAC300] px-5 text-sm font-extrabold text-[#0F0F0F]"
                  >
                    {isDemoMode
                      ? t('map.reportAnimalCta')
                      : isVerifiedRescuer
                        ? t('map.startRescue')
                        : t('map.trackCase')}
                  </Link>
                )}

                <PillButton
                  variant="white"
                  size="md"
                  onClick={() => setListOpen(true)}
                  className="lg:hidden"
                >
                  {t('map.openList')} ({filteredReports.length})
                </PillButton>
              </div>
            </>
          ) : (
            <p className="text-sm text-[#5C5C5C] dark:text-[#A3A3A3] text-center py-2">
              {t('map.emptyList')}
            </p>
          )}
        </div>
      </div>

      {/* Mobile Bottom Sheet List */}
      <BottomSheet
        open={listOpen}
        onClose={() => setListOpen(false)}
        title={t('map.listHeading')}
      >
        <div className="space-y-3">
          {filteredReports.map((item) => (
            <CaseCard
              key={item.id}
              title={`${item.species || t('report.aiUnknown')} · ${t(`report.conditions.${item.condition}`, { defaultValue: item.condition })}`}
              location={item.address_label ?? 'Dhaka'}
              timeAgo={item.status}
              severity={getSeverityLevel(item.severity)}
              distanceLabel={
                typeof ('distance_km' in item && item.distance_km) === 'number'
                  ? `${(item as VolunteerReportDetail).distance_km!.toFixed(1)} km`
                  : `${haversineKm(referencePoint, getPinLocation(item)).toFixed(1)} km`
              }
              onOpen={() => {
                selectAndFlyTo(item);
                setListOpen(false);
              }}
              className={activeReport?.id === item.id ? 'ring-2 ring-[#FFD60A]' : ''}
            />
          ))}
        </div>
      </BottomSheet>
    </div>
  );
}
