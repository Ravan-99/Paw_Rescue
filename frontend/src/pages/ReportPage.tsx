import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  MapPin,
  Mic,
  MicOff,
  Radio,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Trash2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { LeafletMap } from '../components/LeafletMap';
import { useAuth } from '../context/useAuth';
import { useRealtimeReports } from '../hooks/useRealtimeReports';
import { useVoiceInput } from '../hooks/useVoiceInput';
import {
  ApiError,
  createReport,
  getApiBaseUrl,
  reverseGeocode,
  runAiTriage,
  searchGeocode,
  uploadReportImage,
  type AITriageSuggestion,
  type ConditionType,
  type GeoPoint,
  type GeocodeSearchItem,
  type PublicReportSummary,
} from '../lib/api';
import {
  compressImageToLimit,
  ImageCompressionError,
} from '../lib/imageCompression';
import {
  dataUrlToFile,
  enqueueOfflineReport,
  getQueuedReports,
  syncOfflineReports,
} from '../lib/offlineQueue';

const CONDITIONS: ConditionType[] = [
  'injured',
  'sick',
  'abandoned',
  'needs_assistance',
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  const kb = bytes / 1024;
  if (kb < 1024) {
    return `${kb.toFixed(1)} KB`;
  }
  return `${(kb / 1024).toFixed(2)} MB`;
}

function formatPercent(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return '—';
  }
  return `${Math.round(value * 100)}%`;
}

export function ReportPage() {
  const { t } = useTranslation();
  const { session, user } = useAuth();
  const {
    isSupported: isVoiceSupported,
    isListening,
    transcript,
    error: voiceError,
    locale: voiceLocale,
    startListening,
    stopListening,
  } = useVoiceInput();

  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [queuedCount, setQueuedCount] = useState<number>(
    () => getQueuedReports().length,
  );

  const [condition, setCondition] = useState<ConditionType>('injured');
  const [description, setDescription] = useState('');
  const descriptionBeforeVoiceRef = useRef('');

  const [latInput, setLatInput] = useState('');
  const [lngInput, setLngInput] = useState('');
  const [addressLabel, setAddressLabel] = useState('');

  const [originalSize, setOriginalSize] = useState<number | null>(null);
  const [compressedFile, setCompressedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isCompressing, setIsCompressing] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);

  const [isLocating, setIsLocating] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [locationQuery, setLocationQuery] = useState('');
  const [isSearchingLocation, setIsSearchingLocation] = useState(false);
  const [searchResults, setSearchResults] = useState<GeocodeSearchItem[]>([]);
  const [searchError, setSearchError] = useState<string | null>(null);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [submittedReport, setSubmittedReport] =
    useState<PublicReportSummary | null>(null);
  const [aiSuggestion, setAiSuggestion] = useState<AITriageSuggestion | null>(
    null,
  );

  const { isLive: isRealtimeLive } = useRealtimeReports({
    enabled: Boolean(submittedReport?.id),
    onReportChange: (payload) => {
      const updated = payload.new as { id?: string; status?: string } | null;
      if (
        updated &&
        submittedReport?.id &&
        updated.id === submittedReport.id &&
        typeof updated.status === 'string'
      ) {
        const nextStatus = updated.status;
        setSubmittedReport((prev) =>
          prev ? { ...prev, status: nextStatus } : prev,
        );
      }
    },
  });

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const selectionGenRef = useRef(0);

  const parsedLat = Number.parseFloat(latInput);
  const parsedLng = Number.parseFloat(lngInput);
  const selectedGeoPoint: GeoPoint | null =
    latInput.trim() !== '' &&
    lngInput.trim() !== '' &&
    Number.isFinite(parsedLat) &&
    Number.isFinite(parsedLng) &&
    parsedLat >= -90 &&
    parsedLat <= 90 &&
    parsedLng >= -180 &&
    parsedLng <= 180
      ? { lat: parsedLat, lng: parsedLng }
      : null;

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  useEffect(() => {
    if (!transcript) {
      return;
    }
    const base = descriptionBeforeVoiceRef.current.trim();
    const combined = base ? `${base} ${transcript}`.trim() : transcript;
    setDescription(combined);
  }, [transcript]);

  async function handlePhotoChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    const gen = ++selectionGenRef.current;
    setImageError(null);

    if (!file) {
      return;
    }

    setIsCompressing(true);
    try {
      const compressed = await compressImageToLimit(file);
      if (gen !== selectionGenRef.current) {
        return;
      }
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
      setOriginalSize(file.size);
      setCompressedFile(compressed);
      setPreviewUrl(URL.createObjectURL(compressed));
    } catch (err) {
      if (gen !== selectionGenRef.current) {
        return;
      }
      setCompressedFile(null);
      setOriginalSize(null);
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
        setPreviewUrl(null);
      }
      if (err instanceof ImageCompressionError) {
        setImageError(t(`report.imageErrors.${err.code}`));
      } else {
        setImageError(t('report.imageErrors.COMPRESSION_FAILED'));
      }
    } finally {
      if (gen === selectionGenRef.current) {
        setIsCompressing(false);
      }
    }
  }

  function handleRemovePhoto() {
    selectionGenRef.current += 1;
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
    }
    setPreviewUrl(null);
    setCompressedFile(null);
    setOriginalSize(null);
    setImageError(null);
    setIsCompressing(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }

  function handleVoiceToggle() {
    if (isListening) {
      stopListening();
      return;
    }
    descriptionBeforeVoiceRef.current = description;
    startListening();
  }

  async function tryReverseGeocode(lat: number, lng: number) {
    if (!isOnline) {
      return;
    }
    try {
      const result = await reverseGeocode(lat, lng);
      const label = (result.address_label ?? result.display_name ?? '').trim();
      if (label) {
        setAddressLabel(label);
      }
    } catch {
      // Gracefully ignore reverse geocoding errors
    }
  }

  function handleMapLocationSelect(lat: number, lng: number) {
    setGpsError(null);
    setSearchResults([]);
    setLatInput(lat.toFixed(6));
    setLngInput(lng.toFixed(6));
    void tryReverseGeocode(lat, lng);
  }

  async function handleLocationSearch() {
    const trimmed = locationQuery.trim();
    if (trimmed.length < 2) {
      setSearchError(t('report.searchTooShort'));
      return;
    }

    setSearchError(null);
    setIsSearchingLocation(true);
    try {
      const result = await searchGeocode(trimmed);
      setSearchResults(result.items);
      if (result.items.length === 0) {
        setSearchError(t('report.searchNoResults'));
      }
    } catch {
      setSearchError(t('report.searchFailed'));
      setSearchResults([]);
    } finally {
      setIsSearchingLocation(false);
    }
  }

  function handleSelectSearchResult(item: GeocodeSearchItem) {
    setGpsError(null);
    setSearchError(null);
    setSearchResults([]);
    setLatInput(item.lat.toFixed(6));
    setLngInput(item.lng.toFixed(6));
    setAddressLabel(item.display_name);
  }

  function handleUseMyGps() {
    setGpsError(null);

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsError(t('report.gpsUnsupported'));
      return;
    }

    setIsLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const lat = position.coords.latitude;
        const lng = position.coords.longitude;
        setLatInput(lat.toFixed(6));
        setLngInput(lng.toFixed(6));
        setIsLocating(false);
        void tryReverseGeocode(lat, lng);
      },
      (err) => {
        setGpsError(t('report.gpsError', { message: err.message }));
        setIsLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 },
    );
  }

  async function handleSyncQueue() {
    setIsSyncing(true);
    setFormError(null);
    setStatusMessage(null);

    try {
      const result = await syncOfflineReports(
        getApiBaseUrl(),
        session?.access_token,
        {
          uploadDataUrl: (dataUrl, fileName, mimeType) =>
            uploadReportImage(
              dataUrlToFile(dataUrl, fileName, mimeType),
              user?.id,
            ),
        },
      );
      setQueuedCount(result.remaining);

      if (result.failed > 0) {
        setStatusMessage(
          t('report.syncPartial', {
            synced: result.synced,
            failed: result.failed,
          }),
        );
      } else if (result.synced > 0) {
        setStatusMessage(t('report.syncSuccess', { count: result.synced }));
        const latest = result.responses[result.responses.length - 1];
        if (latest) {
          setSubmittedReport(latest.report);
          setAiSuggestion(latest.ai_triage);
        }
      }
    } finally {
      setIsSyncing(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setStatusMessage(null);
    setSubmittedReport(null);
    setAiSuggestion(null);

    const lat = Number.parseFloat(latInput);
    const lng = Number.parseFloat(lngInput);

    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180
    ) {
      setFormError(t('report.locationInvalid'));
      return;
    }

    const payload = {
      condition,
      description: description.trim() || undefined,
      location: { lat, lng },
      address_label: addressLabel.trim() || undefined,
      run_ai_triage: true,
    };

    if (!isOnline) {
      setIsSubmitting(true);
      try {
        const enqueueResult = await enqueueOfflineReport({
          payload,
          imageFile: compressedFile,
        });
        if (enqueueResult.saved) {
          setQueuedCount(getQueuedReports().length);
          setStatusMessage(t('report.queuedSuccess'));
        } else {
          setFormError(t('report.queueSaveFailed'));
        }
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    setIsSubmitting(true);
    try {
      const accessToken = session?.access_token;
      const apiBaseUrl = getApiBaseUrl();
      let storagePath: string | undefined;
      let preTriage: AITriageSuggestion | null = null;

      if (compressedFile) {
        storagePath = await uploadReportImage(compressedFile, user?.id);
        if (!storagePath) {
          setFormError(t('report.uploadFailed'));
          return;
        }
        try {
          preTriage = await runAiTriage({
            image: compressedFile,
            lat,
            lng,
            accessToken,
            apiBaseUrl,
          });
        } catch {
          preTriage = {
            is_ai_suggestion: true,
            model_status: 'degraded_manual_triage',
          };
        }
      }

      const created = await createReport({
        payload: {
          ...payload,
          ...(storagePath ? { storage_path: storagePath } : {}),
        },
        accessToken,
        apiBaseUrl,
      });

      setSubmittedReport(created.report);
      setAiSuggestion(created.ai_triage ?? preTriage);
      setStatusMessage(
        t('report.reportSavedSuccess', { id: created.report.id }),
      );
    } catch (err) {
      if (err instanceof ApiError) {
        setFormError(t('report.submitError', { message: err.message }));
      } else {
        const enqueueResult = await enqueueOfflineReport({
          payload,
          imageFile: compressedFile,
        });
        if (enqueueResult.saved) {
          setQueuedCount(getQueuedReports().length);
          setStatusMessage(t('report.queuedSuccess'));
        } else {
          setFormError(t('report.queueSaveFailed'));
        }
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="report-layout">
      <section className="card" aria-labelledby="report-heading">
        <div className="report-header-row">
          <div className="card-icon" aria-hidden="true">
            <Camera size={20} />
          </div>
          <span
            className={`status-pill ${isOnline ? 'online' : 'offline'}`}
            role="status"
          >
            {isOnline ? <Wifi size={14} /> : <WifiOff size={14} />}
            {isOnline ? t('report.onlineStatus') : t('report.offlineStatus')}
          </span>
        </div>

        <h1 id="report-heading">{t('report.title')}</h1>
        <p>{t('report.subtitle')}</p>

        {!isOnline && (
          <div className="notice-box" role="status">
            <WifiOff size={18} aria-hidden="true" />
            <span>{t('report.offlineBanner')}</span>
          </div>
        )}

        {queuedCount > 0 && (
          <div className="notice-box info queue-bar" role="status">
            <div>
              <strong>{t('report.queueHeading')}:</strong>{' '}
              <span>{t('report.queuedCount', { count: queuedCount })}</span>
            </div>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleSyncQueue}
              disabled={!isOnline || isSyncing}
            >
              <RefreshCw size={16} aria-hidden="true" />
              {isSyncing ? t('report.syncing') : t('report.syncNow')}
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate>
          <div className="form-group">
            <label htmlFor="report-photo">{t('report.photoLabel')}</label>
            <input
              ref={fileInputRef}
              id="report-photo"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="form-input"
              onChange={handlePhotoChange}
            />
            <span className="field-hint">{t('report.photoHint')}</span>

            {isCompressing && (
              <p className="field-hint" role="status">
                {t('report.compressing')}
              </p>
            )}

            {imageError && (
              <div className="notice-box error" role="alert">
                <AlertTriangle size={18} aria-hidden="true" />
                <span>{imageError}</span>
              </div>
            )}

            {previewUrl && compressedFile && (
              <div className="photo-preview-box">
                <img
                  src={previewUrl}
                  alt={t('report.photoPreviewAlt')}
                  className="photo-preview-img"
                />
                <div className="size-badges">
                  {originalSize !== null && (
                    <span className="size-badge">
                      {t('report.originalSize', {
                        size: formatBytes(originalSize),
                      })}
                    </span>
                  )}
                  <span className="size-badge compressed">
                    {t('report.compressedSize', {
                      size: formatBytes(compressedFile.size),
                    })}
                  </span>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={handleRemovePhoto}
                  >
                    <Trash2 size={15} aria-hidden="true" />
                    {t('report.removePhoto')}
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="form-group">
            <label htmlFor="report-condition">
              {t('report.conditionLabel')}
            </label>
            <select
              id="report-condition"
              className="form-select"
              value={condition}
              onChange={(e) => setCondition(e.target.value as ConditionType)}
            >
              {CONDITIONS.map((item) => (
                <option key={item} value={item}>
                  {t(`report.conditions.${item}`)}
                </option>
              ))}
            </select>
          </div>

          <div className="form-group">
            <label htmlFor="report-description">
              {t('report.descriptionLabel')}
            </label>
            <textarea
              id="report-description"
              className="form-textarea"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t('report.descriptionPlaceholder')}
              maxLength={2000}
            />
            <div className="voice-row">
              <button
                type="button"
                className={`btn ${isListening ? 'btn-voice-active' : 'btn-secondary'}`}
                onClick={handleVoiceToggle}
                disabled={!isVoiceSupported}
                aria-pressed={isListening}
              >
                {isListening ? (
                  <MicOff size={16} aria-hidden="true" />
                ) : (
                  <Mic size={16} aria-hidden="true" />
                )}
                {isListening
                  ? t('report.voiceStop')
                  : t('report.voiceStart', { locale: voiceLocale })}
              </button>

              {isListening && (
                <span className="field-hint" role="status">
                  {t('report.voiceListening', { locale: voiceLocale })}
                </span>
              )}

              {!isVoiceSupported && (
                <span className="field-hint">{t('report.voiceUnsupported')}</span>
              )}
            </div>
            {voiceError && (
              <div className="notice-box error" role="alert">
                <span>{t('report.voiceError', { error: voiceError })}</span>
              </div>
            )}
          </div>

          <div className="form-group">
            <div className="report-header-row">
              <label>{t('report.locationHeading')}</label>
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

            <div className="location-search-row">
              <input
                id="report-location-search"
                type="text"
                className="form-input"
                value={locationQuery}
                onChange={(e) => setLocationQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleLocationSearch();
                  }
                }}
                placeholder={t('report.searchPlaceholder')}
                aria-label={t('report.searchPlaceholder')}
              />
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => void handleLocationSearch()}
                disabled={isSearchingLocation || !isOnline}
              >
                <Search size={16} aria-hidden="true" />
                {isSearchingLocation
                  ? t('report.searching')
                  : t('report.searchButton')}
              </button>
            </div>

            {searchError && (
              <p className="field-hint" role="status">
                {searchError}
              </p>
            )}

            {searchResults.length > 0 && (
              <ul className="search-results-list" aria-label={t('report.searchResultsLabel')}>
                {searchResults.map((item, idx) => (
                  <li key={`${item.lat}-${item.lng}-${idx}`}>
                    <button
                      type="button"
                      className="search-result-btn"
                      onClick={() => handleSelectSearchResult(item)}
                    >
                      <MapPin size={14} aria-hidden="true" />
                      <span>{item.display_name}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {gpsError && (
              <div className="notice-box error" role="alert">
                <span>{gpsError}</span>
              </div>
            )}

            <LeafletMap
              selectedLocation={selectedGeoPoint}
              center={selectedGeoPoint ?? undefined}
              onLocationSelect={handleMapLocationSelect}
              ariaLabel={t('report.mapPickerAriaLabel')}
              height="260px"
              interactiveHint={t('report.mapPickerHint')}
            />

            <div
              className={`notice-box ${selectedGeoPoint ? 'info' : ''}`}
              role="status"
            >
              <MapPin size={16} aria-hidden="true" />
              <span>
                {selectedGeoPoint
                  ? t('report.locationPinned')
                  : t('report.locationNotPinned')}
              </span>
            </div>

            <div className="form-group">
              <label htmlFor="report-address">{t('report.addressLabel')}</label>
              <input
                id="report-address"
                type="text"
                className="form-input"
                value={addressLabel}
                onChange={(e) => setAddressLabel(e.target.value)}
                placeholder={t('report.addressPlaceholder')}
                maxLength={300}
              />
            </div>
          </div>

          {formError && (
            <div className="notice-box error" role="alert">
              <AlertTriangle size={18} aria-hidden="true" />
              <span>{formError}</span>
            </div>
          )}

          {statusMessage && (
            <div className="notice-box info" role="status">
              <CheckCircle2 size={18} aria-hidden="true" />
              <span>{statusMessage}</span>
            </div>
          )}

          <button
            type="submit"
            className="btn btn-primary"
            disabled={isSubmitting || isCompressing}
          >
            <Send size={16} aria-hidden="true" />
            {isSubmitting
              ? t('report.submitting')
              : isOnline
                ? t('report.submitOnline')
                : t('report.submitOffline')}
          </button>
        </form>
      </section>

      {submittedReport && (
        <section
          className="card"
          aria-labelledby="latest-report-status-heading"
        >
          <div className="report-header-row">
            <h2 id="latest-report-status-heading">
              {t('report.latestStatusHeading')}
            </h2>
            <span className="pill-badge realtime-badge" role="status">
              <Radio size={14} aria-hidden="true" />
              {isRealtimeLive
                ? t('report.realtimeLive')
                : t('report.realtimeOffline')}
            </span>
          </div>
          <div className="report-header-row">
            <span className="field-hint">
              {t('report.latestStatusId', { id: submittedReport.id })}
            </span>
            <span className="size-badge" data-testid="latest-report-status">
              {t('report.latestStatusLabel')}: {submittedReport.status}
            </span>
          </div>
        </section>
      )}

      {aiSuggestion && (
        <section
          className="card ai-suggestion-card"
          aria-labelledby="ai-triage-heading"
        >
          <div className="report-header-row">
            <h2 id="ai-triage-heading">
              <Sparkles size={18} aria-hidden="true" /> {t('report.aiCardTitle')}
            </h2>
            <span className="pill-badge">{t('report.aiBadge')}</span>
          </div>

          <p>{t('report.aiDisclaimer')}</p>

          {aiSuggestion.model_status === 'degraded_manual_triage' ? (
            <div className="notice-box" role="status">
              <AlertTriangle size={18} aria-hidden="true" />
              <span>{t('report.aiDegradedNotice')}</span>
            </div>
          ) : (
            <>
              {aiSuggestion.animal_detected === false && (
                <div className="notice-box" role="status">
                  <span>{t('report.aiNoAnimal')}</span>
                </div>
              )}

              <div className="ai-metrics-grid">
                <div className="ai-metric">
                  <span className="ai-metric-label">
                    {t('report.aiSpecies')}
                  </span>
                  <span className="ai-metric-value">
                    {aiSuggestion.species || t('report.aiUnknown')}
                  </span>
                </div>

                <div className="ai-metric">
                  <span className="ai-metric-label">
                    {t('report.aiCondition')}
                  </span>
                  <span className="ai-metric-value">
                    {aiSuggestion.condition
                      ? t(`report.conditions.${aiSuggestion.condition}`)
                      : t(`report.conditions.${submittedReport?.condition ?? condition}`)}
                  </span>
                </div>

                <div className="ai-metric">
                  <span className="ai-metric-label">
                    {t('report.aiSeverity')}
                  </span>
                  <span className="ai-metric-value">
                    {formatPercent(aiSuggestion.severity)}
                  </span>
                </div>

                <div className="ai-metric">
                  <span className="ai-metric-label">
                    {t('report.aiConfidence')}
                  </span>
                  <span className="ai-metric-value">
                    {formatPercent(
                      aiSuggestion.condition_confidence ??
                        aiSuggestion.species_confidence,
                    )}
                  </span>
                </div>
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );
}
