import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, MapPin, Radio, RefreshCw, ShieldCheck } from 'lucide-react';
import { LeafletMap, type LeafletMapMarker } from '../components/LeafletMap';
import { useRealtimeReports } from '../hooks/useRealtimeReports';
import { fetchPublicReports, type PublicReportSummary } from '../lib/api';

const STATUS_FILTERS = [
  'All',
  'Pending',
  'Accepted',
  'In Progress',
  'Rescued',
] as const;

type StatusFilter = (typeof STATUS_FILTERS)[number];

const STATUS_KEY_MAP: Record<StatusFilter, string> = {
  All: 'map.filters.all',
  Pending: 'map.filters.pending',
  Accepted: 'map.filters.accepted',
  'In Progress': 'map.filters.inProgress',
  Rescued: 'map.filters.rescued',
};

export function MapPage() {
  const { t } = useTranslation();
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('All');
  const [reports, setReports] = useState<PublicReportSummary[]>([]);
  const [total, setTotal] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const loadReports = useCallback(async (filter: StatusFilter) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchPublicReports(
        filter === 'All' ? undefined : filter,
        1,
        50,
      );
      setReports(res.items ?? []);
      setTotal(res.total ?? res.items?.length ?? 0);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : t('map.loadErrorFallback');
      setError(message);
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void loadReports(statusFilter);
  }, [loadReports, statusFilter]);

  const { isLive, isConfigured: isRealtimeConfigured } = useRealtimeReports({
    onReportChange: () => {
      void loadReports(statusFilter);
    },
  });

  const markers: LeafletMapMarker[] = useMemo(
    () =>
      reports.map((report) => {
        const conditionLabel = t(`report.conditions.${report.condition}`, {
          defaultValue: report.condition,
        });
        const title = report.species
          ? `${conditionLabel} (${report.species})`
          : conditionLabel;
        const subtitle =
          report.address_label ||
          report.description ||
          `${report.coarse_location.lat.toFixed(3)}, ${report.coarse_location.lng.toFixed(3)}`;
        return {
          id: report.id,
          lat: report.coarse_location.lat,
          lng: report.coarse_location.lng,
          title,
          subtitle,
          status: report.status,
        };
      }),
    [reports, t],
  );

  const mapCenter = useMemo(() => {
    if (reports.length > 0) {
      return reports[0].coarse_location;
    }
    return undefined;
  }, [reports]);

  return (
    <div className="report-layout">
      <section className="card" aria-labelledby="map-heading">
        <div className="report-header-row">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <div className="card-icon" aria-hidden="true" style={{ marginBottom: 0 }}>
              <MapPin size={20} />
            </div>
            <div>
              <h1 id="map-heading" style={{ margin: 0 }}>
                {t('map.title')}
              </h1>
              <p>{t('map.subtitle')}</p>
            </div>
          </div>

          <div className="size-badges">
            <span className="pill-badge realtime-badge" role="status">
              <Radio size={14} aria-hidden="true" />
              {isLive
                ? t('map.realtimeLive')
                : isRealtimeConfigured
                  ? t('map.realtimeConnecting')
                  : t('map.realtimeOffline')}
            </span>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void loadReports(statusFilter)}
              disabled={loading}
            >
              <RefreshCw size={16} aria-hidden="true" />
              {t('map.refresh')}
            </button>
          </div>
        </div>

        <div className="notice-box info" role="note">
          <ShieldCheck size={20} aria-hidden="true" />
          <span>{t('map.privacyNotice')}</span>
        </div>

        <div
          className="filter-row"
          role="group"
          aria-label={t('map.filterGroupLabel')}
        >
          {STATUS_FILTERS.map((filter) => (
            <button
              key={filter}
              type="button"
              className={`btn ${statusFilter === filter ? 'btn-primary' : 'btn-secondary'}`}
              aria-pressed={statusFilter === filter}
              onClick={() => setStatusFilter(filter)}
            >
              {t(STATUS_KEY_MAP[filter])}
            </button>
          ))}
        </div>

        {error && (
          <div className="notice-box error" role="alert">
            <AlertTriangle size={18} aria-hidden="true" />
            <span>{t('map.loadError', { message: error })}</span>
          </div>
        )}

        <LeafletMap
          center={mapCenter}
          markers={markers}
          ariaLabel={t('map.mapAriaLabel')}
          height="380px"
        />
      </section>

      <section className="card" aria-labelledby="map-list-heading">
        <div className="report-header-row">
          <h2 id="map-list-heading">{t('map.listHeading')}</h2>
          <span className="pill-badge">
            {t('map.totalCount', { count: total })}
          </span>
        </div>

        {loading ? (
          <p role="status">{t('map.loading')}</p>
        ) : reports.length === 0 ? (
          <p>{t('map.emptyList')}</p>
        ) : (
          <ul className="checklist" aria-label={t('map.listAriaLabel')}>
            {reports.map((report) => (
              <li key={report.id} className="report-list-item">
                <div className="report-header-row" style={{ marginBottom: '0.35rem' }}>
                  <strong>
                    {t(`report.conditions.${report.condition}`, {
                      defaultValue: report.condition,
                    })}
                    {report.species ? ` — ${report.species}` : ''}
                  </strong>
                  <div className="size-badges">
                    <span className="size-badge">{report.status}</span>
                    {report.is_ai_suggestion && (
                      <span className="pill-badge">{t('report.aiBadge')}</span>
                    )}
                  </div>
                </div>
                {report.description && (
                  <p style={{ marginBottom: '0.35rem' }}>{report.description}</p>
                )}
                <p className="field-hint">
                  {report.address_label
                    ? `${report.address_label} · `
                    : ''}
                  {t('map.coarseCoords', {
                    lat: report.coarse_location.lat.toFixed(3),
                    lng: report.coarse_location.lng.toFixed(3),
                  })}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
