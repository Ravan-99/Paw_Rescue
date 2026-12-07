import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import confetti from 'canvas-confetti';
import { motion, useReducedMotion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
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
  Upload,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { LeafletMap } from '../components/LeafletMap';
import {
  Chip,
  ConfidenceBar,
  PillButton,
  StatusTimeline,
} from '../components/ui';
import { useAuth } from '../context/useAuth';
import { useUiStore } from '../stores/uiStore';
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
  const { t, i18n } = useTranslation();
  const { session, user } = useAuth();
  const theme = useUiStore((s) => s.theme);
  const prefersReducedMotion = useReducedMotion();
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

  const [wizardStep, setWizardStep] = useState<1 | 2 | 3 | 4>(1);
  const [species, setSpecies] = useState('');
  const [condition, setCondition] = useState<ConditionType>('injured');
  const [description, setDescription] = useState('');
  const descriptionBeforeVoiceRef = useRef('');
  const [isAnalyzingAi, setIsAnalyzingAi] = useState(false);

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
    setAiSuggestion(null);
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
      ...(species.trim() ? { species: species.trim() } : {}),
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
      let preTriage: AITriageSuggestion | null = aiSuggestion;

      if (compressedFile) {
        storagePath = await uploadReportImage(compressedFile, user?.id);
        if (!storagePath) {
          setFormError(t('report.uploadFailed'));
          return;
        }
        if (!preTriage) {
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
      if (
        !prefersReducedMotion &&
        typeof window !== 'undefined' &&
        !navigator.userAgent.includes('jsdom')
      ) {
        try {
          void confetti({
            particleCount: 55,
            spread: 65,
            origin: { y: 0.7 },
            colors: ['#FFD60A', '#0F0F0F', '#0F766E'],
          });
        } catch {
          // ignore confetti errors in headless/jsdom
        }
      }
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

  async function handleGoToReviewStep() {
    setFormError(null);
    if (isOnline && compressedFile && !aiSuggestion) {
      setIsAnalyzingAi(true);
      try {
        const result = await runAiTriage({
          image: compressedFile,
          lat: selectedGeoPoint?.lat,
          lng: selectedGeoPoint?.lng,
          accessToken: session?.access_token,
          apiBaseUrl: getApiBaseUrl(),
        });
        setAiSuggestion(result);
      } catch {
        setAiSuggestion({
          is_ai_suggestion: true,
          model_status: 'degraded_manual_triage',
        });
      } finally {
        setIsAnalyzingAi(false);
      }
    }
    setWizardStep(4);
  }

  function handleResetWizard() {
    setSubmittedReport(null);
    setAiSuggestion(null);
    setStatusMessage(null);
    setFormError(null);
    setSpecies('');
    setDescription('');
    setCompressedFile(null);
    setPreviewUrl(null);
    setWizardStep(1);
  }

  const progressPct = Math.round((wizardStep / 4) * 100);
  const isBangla = i18n.language.startsWith('bn');
  const aiSummaryText = isBangla
    ? aiSuggestion?.condition_summary_bn || aiSuggestion?.condition_summary_en
    : aiSuggestion?.condition_summary_en || aiSuggestion?.condition_summary_bn;
  const hasSpeciesMismatch = Boolean(
    species.trim() &&
      aiSuggestion?.species &&
      species.trim().toLowerCase() !== aiSuggestion.species.trim().toLowerCase(),
  );

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-6">
      {/* Header + Progress Card */}
      <section
        aria-labelledby="report-heading"
        className="rounded-[30px] bg-white dark:bg-[#1C1C1C] p-6 sm:p-8 border border-[#E5E5E5] dark:border-[#2E2E2E] shadow-[0_12px_32px_rgba(15,15,15,0.06)] space-y-5"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="inline-flex items-center gap-2.5">
            <span
              className="inline-flex items-center justify-center w-11 h-11 rounded-2xl bg-[#FFD60A] text-[#0F0F0F] shadow-xs"
              aria-hidden="true"
            >
              <Camera size={20} strokeWidth={2.2} />
            </span>
            <span className="text-xs font-bold uppercase tracking-wider text-[#5C5C5C] dark:text-[#A3A3A3]">
              4-Step Rescue Intake
            </span>
          </div>

          <span
            role="status"
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-bold border ${
              isOnline
                ? 'bg-[#DCFCE7] text-[#166534] border-[#BBF7D0] dark:bg-[#052E16] dark:text-[#86EFAC] dark:border-[#14532D]'
                : 'bg-[#FEE2E2] text-[#991B1B] border-[#FECACA] dark:bg-[#450A0A] dark:text-[#FCA5A5] dark:border-[#7F1D1D]'
            }`}
          >
            {isOnline ? <Wifi size={14} /> : <WifiOff size={14} />}
            {isOnline ? t('report.onlineStatus') : t('report.offlineStatus')}
          </span>
        </div>

        <div>
          <h1
            id="report-heading"
            className="heading-display text-3xl sm:text-4xl text-[#0F0F0F] dark:text-white"
          >
            {t('report.title')}
          </h1>
          <p className="text-sm sm:text-base text-[#5C5C5C] dark:text-[#A3A3A3] mt-1.5">
            {t('report.subtitle')}
          </p>
        </div>

        {/* Animated Yellow Progress Bar */}
        <div className="space-y-2">
          <div className="h-2 w-full rounded-full bg-[#F4F4F4] dark:bg-[#262626] overflow-hidden">
            <motion.div
              className="h-full rounded-full bg-[#FFD60A]"
              initial={false}
              animate={{ width: `${progressPct}%` }}
              transition={
                prefersReducedMotion
                  ? { duration: 0 }
                  : { type: 'spring', stiffness: 260, damping: 28 }
              }
            />
          </div>
          <div className="grid grid-cols-4 gap-1 text-[11px] font-bold">
            {(
              [
                { step: 1, label: `01 ${t('report.wizard.step1')}` },
                { step: 2, label: `02 ${t('report.wizard.step2')}` },
                { step: 3, label: `03 ${t('report.wizard.step3')}` },
                { step: 4, label: `04 ${t('report.wizard.step4')}` },
              ] as const
            ).map((item) => (
              <button
                key={item.step}
                type="button"
                onClick={() => {
                  if (item.step === 4) {
                    void handleGoToReviewStep();
                  } else {
                    setWizardStep(item.step);
                  }
                }}
                aria-current={wizardStep === item.step ? 'step' : undefined}
                className={`text-left px-2 py-1.5 rounded-lg transition-colors cursor-pointer ${
                  wizardStep === item.step
                    ? 'text-[#0F0F0F] dark:text-white bg-[#FFF7CC] dark:bg-[#262626]'
                    : 'text-[#5C5C5C] dark:text-[#A3A3A3] hover:text-[#0F0F0F] dark:hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {!isOnline && (
          <div
            role="status"
            className="flex items-start gap-3 rounded-2xl bg-[#FEF3C7] dark:bg-[#451A03] text-[#92400E] dark:text-[#FCD34D] p-4 text-xs font-medium border border-[#FDE68A] dark:border-[#78350F]"
          >
            <WifiOff size={18} className="shrink-0 mt-0.5" aria-hidden="true" />
            <span>{t('report.offlineBanner')}</span>
          </div>
        )}

        {queuedCount > 0 && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#F4F4F4] dark:bg-[#262626] p-4 border border-[#E5E5E5] dark:border-[#3A3A3A]"
          >
            <div className="text-xs sm:text-sm">
              <strong className="text-[#0F0F0F] dark:text-white">
                {t('report.queueHeading')}:
              </strong>{' '}
              <span className="text-[#5C5C5C] dark:text-[#A3A3A3]">
                {t('report.queuedCount', { count: queuedCount })}
              </span>
            </div>
            <PillButton
              variant="black"
              size="sm"
              onClick={handleSyncQueue}
              disabled={!isOnline || isSyncing}
            >
              <RefreshCw
                size={15}
                className={isSyncing ? 'animate-spin' : undefined}
                aria-hidden="true"
              />
              {isSyncing ? t('report.syncing') : t('report.syncNow')}
            </PillButton>
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate className="space-y-7 pt-2">
          {/* STEP 01: Camera-First Photo Dropzone */}
          <div className={wizardStep === 1 ? 'space-y-4' : 'hidden'}>
            <div className="flex items-center justify-between">
              <label
                htmlFor="report-photo"
                className="text-sm font-extrabold text-[#0F0F0F] dark:text-white flex items-center gap-2"
              >
                <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-[#0F0F0F] text-white dark:bg-[#FFD60A] dark:text-[#0F0F0F] text-xs font-bold">
                  1
                </span>
                {t('report.photoLabel')}
              </label>
            </div>

            <div className="relative rounded-[24px] border-2 border-dashed border-[#D4D4D4] dark:border-[#3A3A3A] bg-[#F4F4F4]/70 dark:bg-[#262626]/60 p-5 transition-colors hover:border-[#FFD60A]">
              <div className="flex flex-col sm:flex-row items-center gap-4">
                <span
                  aria-hidden="true"
                  className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-[#FFD60A] text-[#0F0F0F] shrink-0 shadow-xs"
                >
                  <Upload size={22} strokeWidth={2.2} />
                </span>
                <div className="flex-1 text-center sm:text-left space-y-1">
                  <p className="text-xs text-[#5C5C5C] dark:text-[#A3A3A3]">
                    {t('report.photoHint')}
                  </p>
                  <input
                    ref={fileInputRef}
                    id="report-photo"
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handlePhotoChange}
                    className="block w-full text-xs text-[#5C5C5C] dark:text-[#A3A3A3] file:mr-3 file:py-2 file:px-4 file:rounded-full file:border-0 file:text-xs file:font-bold file:bg-[#0F0F0F] file:text-white dark:file:bg-[#FFD60A] dark:file:text-[#0F0F0F] hover:file:opacity-90 file:cursor-pointer cursor-pointer"
                  />
                </div>
              </div>

              {isCompressing && (
                <p
                  role="status"
                  className="mt-3 text-xs font-semibold text-[#0F0F0F] dark:text-[#FFD60A]"
                >
                  {t('report.compressing')}
                </p>
              )}

              {previewUrl && compressedFile && (
                <div className="mt-4 flex flex-col sm:flex-row items-center gap-4 rounded-2xl bg-white dark:bg-[#1C1C1C] p-3 border border-[#E5E5E5] dark:border-[#2E2E2E]">
                  <img
                    src={previewUrl}
                    alt={t('report.photoPreviewAlt')}
                    className="w-full sm:w-28 h-36 sm:h-24 rounded-xl object-cover shrink-0"
                  />
                  <div className="flex-1 flex flex-wrap items-center gap-2">
                    {originalSize !== null && (
                      <span className="px-3 py-1 rounded-full bg-[#F4F4F4] dark:bg-[#262626] text-xs font-semibold text-[#5C5C5C] dark:text-[#A3A3A3]">
                        {t('report.originalSize', {
                          size: formatBytes(originalSize),
                        })}
                      </span>
                    )}
                    <span className="px-3 py-1 rounded-full bg-[#CCFBF1] dark:bg-[#042F2E] text-xs font-bold text-[#0F766E] dark:text-[#5EEAD4]">
                      {t('report.compressedSize', {
                        size: formatBytes(compressedFile.size),
                      })}
                    </span>
                    <PillButton
                      variant="white"
                      size="sm"
                      onClick={handleRemovePhoto}
                    >
                      <Trash2 size={14} aria-hidden="true" />
                      {t('report.removePhoto')}
                    </PillButton>
                  </div>
                </div>
              )}
            </div>

            {imageError && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-2xl bg-[#FEE2E2] dark:bg-[#450A0A] text-[#991B1B] dark:text-[#FCA5A5] p-3.5 text-xs font-semibold"
              >
                <AlertTriangle size={16} aria-hidden="true" />
                <span>{imageError}</span>
              </div>
            )}

            <div className="flex justify-end pt-2">
              <PillButton
                type="button"
                variant="yellow"
                onClick={() => setWizardStep(2)}
                disabled={isCompressing}
              >
                <span>{t('report.wizard.next')}</span>
                <ArrowRight size={16} aria-hidden="true" />
              </PillButton>
            </div>
          </div>

          {/* STEP 03: Details & Voice */}
          <div className={wizardStep === 3 ? 'space-y-4' : 'hidden'}>
            <div className="space-y-1.5">
              <label
                htmlFor="report-species"
                className="block text-sm font-bold text-[#0F0F0F] dark:text-white"
              >
                {t('report.wizard.speciesLabel')}
              </label>
              <input
                id="report-species"
                type="text"
                value={species}
                onChange={(e) => setSpecies(e.target.value)}
                placeholder={t('report.wizard.speciesPlaceholder')}
                maxLength={60}
                className="w-full min-h-[44px] rounded-full bg-[#F4F4F4] dark:bg-[#262626] border border-[#E5E5E5] dark:border-[#3A3A3A] px-4 text-sm text-[#0F0F0F] dark:text-white placeholder:text-[#5C5C5C] dark:placeholder:text-[#A3A3A3] focus:outline-2 focus:outline-[#FFD60A]"
              />
            </div>
            <div className="space-y-2.5">
              <label
                htmlFor="report-condition"
                className="text-sm font-extrabold text-[#0F0F0F] dark:text-white flex items-center gap-2"
              >
                <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-[#0F0F0F] text-white dark:bg-[#FFD60A] dark:text-[#0F0F0F] text-xs font-bold">
                  2
                </span>
                {t('report.conditionLabel')}
              </label>

              {/* Tactile yellow/black condition chips */}
              <div className="flex flex-wrap gap-2">
                {CONDITIONS.map((item) => (
                  <Chip
                    key={item}
                    active={condition === item}
                    onClick={() => setCondition(item)}
                  >
                    {t(`report.conditions.${item}`)}
                  </Chip>
                ))}
              </div>

              {/* Accessible select synced with chips for form semantics & keyboard */}
              <select
                id="report-condition"
                value={condition}
                onChange={(e) => setCondition(e.target.value as ConditionType)}
                className="sr-only"
              >
                {CONDITIONS.map((item) => (
                  <option key={item} value={item}>
                    {t(`report.conditions.${item}`)}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2.5">
              <label
                htmlFor="report-description"
                className="block text-sm font-bold text-[#0F0F0F] dark:text-white"
              >
                {t('report.descriptionLabel')}
              </label>
              <textarea
                id="report-description"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={t('report.descriptionPlaceholder')}
                maxLength={2000}
                className="w-full rounded-2xl bg-[#F4F4F4] dark:bg-[#262626] border border-[#E5E5E5] dark:border-[#3A3A3A] px-4 py-3 text-sm text-[#0F0F0F] dark:text-white placeholder:text-[#5C5C5C] dark:placeholder:text-[#A3A3A3] focus:outline-2 focus:outline-[#FFD60A]"
              />

              <div className="flex flex-wrap items-center gap-3">
                <PillButton
                  variant={isListening ? 'yellow' : 'black'}
                  size="sm"
                  onClick={handleVoiceToggle}
                  disabled={!isVoiceSupported}
                  aria-pressed={isListening}
                >
                  {isListening ? (
                    <MicOff size={15} aria-hidden="true" />
                  ) : (
                    <Mic size={15} aria-hidden="true" />
                  )}
                  {isListening
                    ? t('report.voiceStop')
                    : t('report.voiceStart', { locale: voiceLocale })}
                </PillButton>

                {/* Live animated waveform bars when recording */}
                {isListening && (
                  <div
                    role="status"
                    className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#FFF7CC] dark:bg-[#262626] text-xs font-semibold text-[#0F0F0F] dark:text-[#FFD60A]"
                  >
                    <span className="inline-flex items-end gap-0.5 h-3.5" aria-hidden="true">
                      {[0, 1, 2, 3].map((bar) => (
                        <motion.span
                          key={bar}
                          animate={
                            prefersReducedMotion
                              ? undefined
                              : { height: ['4px', '14px', '6px'] }
                          }
                          transition={{
                            duration: 0.6,
                            repeat: Infinity,
                            delay: bar * 0.12,
                          }}
                          className="w-1 rounded-full bg-[#0F0F0F] dark:bg-[#FFD60A]"
                        />
                      ))}
                    </span>
                    <span>{t('report.voiceListening', { locale: voiceLocale })}</span>
                  </div>
                )}

                {!isVoiceSupported && (
                  <span className="text-xs text-[#5C5C5C] dark:text-[#A3A3A3]">
                    {t('report.voiceUnsupported')}
                  </span>
                )}
              </div>

              {voiceError && (
                <div
                  role="alert"
                  className="rounded-2xl bg-[#FEE2E2] dark:bg-[#450A0A] text-[#991B1B] dark:text-[#FCA5A5] p-3 text-xs font-semibold"
                >
                  {t('report.voiceError', { error: voiceError })}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-3 pt-2">
              <PillButton
                type="button"
                variant="white"
                onClick={() => setWizardStep(2)}
              >
                <ArrowLeft size={16} aria-hidden="true" />
                <span>{t('report.wizard.back')}</span>
              </PillButton>

              <PillButton
                type="button"
                variant="yellow"
                onClick={() => void handleGoToReviewStep()}
                disabled={isAnalyzingAi}
              >
                <Sparkles size={16} aria-hidden="true" />
                <span>
                  {isAnalyzingAi
                    ? t('report.wizard.analyzing')
                    : t('report.wizard.analyzeWithAi')}
                </span>
              </PillButton>
            </div>
          </div>

          {/* STEP 02: Location Picker */}
          <div className={wizardStep === 2 ? 'space-y-3' : 'hidden'}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-extrabold text-[#0F0F0F] dark:text-white flex items-center gap-2">
                <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-[#0F0F0F] text-white dark:bg-[#FFD60A] dark:text-[#0F0F0F] text-xs font-bold">
                  3
                </span>
                {t('report.locationHeading')}
              </span>

              <PillButton
                variant="black"
                size="sm"
                onClick={handleUseMyGps}
                disabled={isLocating}
              >
                <MapPin size={15} aria-hidden="true" />
                {isLocating ? t('report.locating') : t('report.useMyGps')}
              </PillButton>
            </div>

            <div className="flex items-center gap-2">
              <input
                id="report-location-search"
                type="text"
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
                className="flex-1 min-h-[44px] rounded-full bg-[#F4F4F4] dark:bg-[#262626] border border-[#E5E5E5] dark:border-[#3A3A3A] px-4 text-sm text-[#0F0F0F] dark:text-white placeholder:text-[#5C5C5C] dark:placeholder:text-[#A3A3A3] focus:outline-2 focus:outline-[#FFD60A]"
              />
              <PillButton
                variant="yellow"
                size="sm"
                onClick={() => void handleLocationSearch()}
                disabled={isSearchingLocation || !isOnline}
              >
                <Search size={15} aria-hidden="true" />
                {isSearchingLocation
                  ? t('report.searching')
                  : t('report.searchButton')}
              </PillButton>
            </div>

            {searchError && (
              <p role="status" className="text-xs text-[#5C5C5C] dark:text-[#A3A3A3]">
                {searchError}
              </p>
            )}

            {searchResults.length > 0 && (
              <ul
                aria-label={t('report.searchResultsLabel')}
                className="rounded-2xl bg-[#F4F4F4] dark:bg-[#262626] border border-[#E5E5E5] dark:border-[#3A3A3A] divide-y divide-[#E5E5E5] dark:divide-[#3A3A3A] overflow-hidden"
              >
                {searchResults.map((item, idx) => (
                  <li key={`${item.lat}-${item.lng}-${idx}`}>
                    <button
                      type="button"
                      onClick={() => handleSelectSearchResult(item)}
                      className="w-full flex items-center gap-2.5 px-4 py-3 text-left text-xs font-medium text-[#0F0F0F] dark:text-white hover:bg-[#FFD60A]/20 cursor-pointer"
                    >
                      <MapPin size={14} className="shrink-0 text-[#0F0F0F] dark:text-[#FFD60A]" aria-hidden="true" />
                      <span>{item.display_name}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {gpsError && (
              <div
                role="alert"
                className="rounded-2xl bg-[#FEE2E2] dark:bg-[#450A0A] text-[#991B1B] dark:text-[#FCA5A5] p-3 text-xs font-semibold"
              >
                {gpsError}
              </div>
            )}

            <div className="rounded-[22px] overflow-hidden border border-[#E5E5E5] dark:border-[#2E2E2E]">
              <LeafletMap
                variant={theme === 'dark' ? 'dark' : 'light'}
                selectedLocation={selectedGeoPoint}
                center={selectedGeoPoint ?? undefined}
                onLocationSelect={handleMapLocationSelect}
                ariaLabel={t('report.mapPickerAriaLabel')}
                height="240px"
                interactiveHint={t('report.mapPickerHint')}
                className="!m-0"
              />
            </div>

            <div
              role="status"
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-full text-xs font-semibold ${
                selectedGeoPoint
                  ? 'bg-[#CCFBF1] text-[#0F766E] dark:bg-[#042F2E] dark:text-[#5EEAD4]'
                  : 'bg-[#F4F4F4] text-[#5C5C5C] dark:bg-[#262626] dark:text-[#A3A3A3]'
              }`}
            >
              <MapPin size={14} aria-hidden="true" />
              <span>
                {selectedGeoPoint
                  ? t('report.locationPinned')
                  : t('report.locationNotPinned')}
              </span>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="report-address"
                className="block text-xs font-bold text-[#0F0F0F] dark:text-white"
              >
                {t('report.addressLabel')}
              </label>
              <input
                id="report-address"
                type="text"
                value={addressLabel}
                onChange={(e) => setAddressLabel(e.target.value)}
                placeholder={t('report.addressPlaceholder')}
                maxLength={300}
                className="w-full min-h-[44px] rounded-full bg-[#F4F4F4] dark:bg-[#262626] border border-[#E5E5E5] dark:border-[#3A3A3A] px-4 text-sm text-[#0F0F0F] dark:text-white placeholder:text-[#5C5C5C] dark:placeholder:text-[#A3A3A3] focus:outline-2 focus:outline-[#FFD60A]"
              />
            </div>

            <div className="flex items-center justify-between gap-3 pt-2">
              <PillButton
                type="button"
                variant="white"
                onClick={() => setWizardStep(1)}
              >
                <ArrowLeft size={16} aria-hidden="true" />
                <span>{t('report.wizard.back')}</span>
              </PillButton>

              <PillButton
                type="button"
                variant="yellow"
                onClick={() => setWizardStep(3)}
              >
                <span>{t('report.wizard.next')}</span>
                <ArrowRight size={16} aria-hidden="true" />
              </PillButton>
            </div>
          </div>

          {/* STEP 04: Review & AI Rescue Brief */}
          {wizardStep === 4 && (
            <div className="space-y-4 rounded-[24px] bg-[#F7F7F7] dark:bg-[#141414] p-5 border border-[#E5E5E5] dark:border-[#2E2E2E]">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-extrabold text-[#0F0F0F] dark:text-white flex items-center gap-2">
                  <Sparkles size={17} className="text-[#FFD60A]" aria-hidden="true" />
                  <span>{t('report.wizard.aiBriefTitle')}</span>
                </h2>
                <span className="px-3 py-1 rounded-full bg-[#FFF7CC] text-[#0F0F0F] text-xs font-bold border border-[#FFD60A]">
                  {t('report.aiBadge')}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="rounded-2xl bg-white dark:bg-[#1C1C1C] p-3.5 border border-[#E5E5E5] dark:border-[#2E2E2E]">
                  <p className="text-[#5C5C5C] dark:text-[#A3A3A3]">
                    {t('report.conditionLabel')}
                  </p>
                  <p className="font-bold text-[#0F0F0F] dark:text-white mt-0.5">
                    {species ? `${species} · ` : ''}
                    {t(`report.conditions.${condition}`)}
                  </p>
                </div>
                <div className="rounded-2xl bg-white dark:bg-[#1C1C1C] p-3.5 border border-[#E5E5E5] dark:border-[#2E2E2E]">
                  <p className="text-[#5C5C5C] dark:text-[#A3A3A3]">
                    {t('report.locationHeading')}
                  </p>
                  <p className="font-bold text-[#0F0F0F] dark:text-white mt-0.5 truncate">
                    {addressLabel ||
                      (selectedGeoPoint
                        ? `${selectedGeoPoint.lat.toFixed(4)}, ${selectedGeoPoint.lng.toFixed(4)}`
                        : t('report.locationNotPinned'))}
                  </p>
                </div>
              </div>

              {hasSpeciesMismatch && (
                <div
                  role="status"
                  className="flex items-start gap-2 rounded-2xl bg-[#FEF3C7] dark:bg-[#451A03] text-[#92400E] dark:text-[#FCD34D] p-3.5 text-xs font-semibold"
                >
                  <AlertTriangle size={16} className="shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    {t('report.wizard.speciesMismatch', {
                      aiSpecies: aiSuggestion?.species ?? '',
                      userSpecies: species,
                    })}
                  </span>
                </div>
              )}

              {aiSuggestion?.model_status === 'degraded_manual_triage' && (
                <div
                  role="status"
                  className="flex items-start gap-2 rounded-2xl bg-[#FEF3C7] dark:bg-[#451A03] text-[#92400E] dark:text-[#FCD34D] p-3.5 text-xs font-semibold"
                >
                  <AlertTriangle size={16} className="shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <p>{t('report.wizard.aiManualNotice')}</p>
                    <p className="font-normal mt-0.5">{t('report.aiDegradedNotice')}</p>
                  </div>
                </div>
              )}

              {aiSummaryText && (
                <div className="rounded-2xl bg-white dark:bg-[#1C1C1C] p-3.5 border border-[#E5E5E5] dark:border-[#2E2E2E] space-y-1">
                  <p className="text-[11px] font-bold uppercase text-[#5C5C5C] dark:text-[#A3A3A3]">
                    {t('report.wizard.summaryLabel')}
                  </p>
                  <p className="text-xs text-[#0F0F0F] dark:text-neutral-200">
                    {aiSummaryText}
                  </p>
                </div>
              )}

              {aiSuggestion?.equipment_needed &&
                aiSuggestion.equipment_needed.length > 0 && (
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-bold uppercase text-[#5C5C5C] dark:text-[#A3A3A3]">
                      {t('report.wizard.equipmentLabel')}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {aiSuggestion.equipment_needed.map((item) => (
                        <span
                          key={item}
                          className="px-2.5 py-1 rounded-full bg-white dark:bg-[#1C1C1C] border border-[#E5E5E5] dark:border-[#2E2E2E] text-xs font-semibold"
                        >
                          {item}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

              {!user && isOnline && (
                <p className="text-xs text-[#5C5C5C] dark:text-[#A3A3A3]">
                  {t('report.wizard.signInPrompt')}
                </p>
              )}
            </div>
          )}

          {formError && (
            <div
              role="alert"
              className="flex items-center gap-2.5 rounded-2xl bg-[#FEE2E2] dark:bg-[#450A0A] text-[#991B1B] dark:text-[#FCA5A5] p-4 text-xs font-semibold"
            >
              <AlertTriangle size={18} className="shrink-0" aria-hidden="true" />
              <span>{formError}</span>
            </div>
          )}

          {statusMessage && (
            <div
              role="status"
              className="flex items-center gap-2.5 rounded-2xl bg-[#CCFBF1] dark:bg-[#042F2E] text-[#0F766E] dark:text-[#5EEAD4] p-4 text-xs font-bold"
            >
              <CheckCircle2 size={18} className="shrink-0" aria-hidden="true" />
              <span>{statusMessage}</span>
            </div>
          )}

          {/* STEP 04: Submit */}
          {wizardStep === 4 && (
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <PillButton
                type="button"
                variant="white"
                onClick={() => setWizardStep(3)}
              >
                <ArrowLeft size={16} aria-hidden="true" />
                <span>{t('report.wizard.back')}</span>
              </PillButton>

              <div className="flex-1">
                <PillButton
                  type="submit"
                  variant="yellow"
                  size="lg"
                  fullWidth
                  disabled={isSubmitting || isCompressing}
                >
                  <Send size={17} strokeWidth={2.2} aria-hidden="true" />
                  {isSubmitting
                    ? t('report.submitting')
                    : isOnline
                      ? t('report.submitOnline')
                      : t('report.submitOffline')}
                </PillButton>
              </div>
            </div>
          )}
        </form>
      </section>

      {/* Live Status Tracking Card */}
      {submittedReport && (
        <section
          aria-labelledby="latest-report-status-heading"
          className="rounded-[30px] bg-white dark:bg-[#1C1C1C] p-6 sm:p-7 border border-[#E5E5E5] dark:border-[#2E2E2E] shadow-sm space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2
              id="latest-report-status-heading"
              className="heading-display text-xl text-[#0F0F0F] dark:text-white"
            >
              {t('report.latestStatusHeading')}
            </h2>
            <span
              role="status"
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#F4F4F4] dark:bg-[#262626] text-xs font-semibold text-[#0F0F0F] dark:text-white"
            >
              <Radio
                size={13}
                className={isRealtimeLive ? 'text-[#16A34A]' : 'text-[#5C5C5C]'}
                aria-hidden="true"
              />
              {isRealtimeLive
                ? t('report.realtimeLive')
                : t('report.realtimeOffline')}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-[#5C5C5C] dark:text-[#A3A3A3] font-mono">
              {t('report.latestStatusId', { id: submittedReport.id })}
            </span>
            <span
              data-testid="latest-report-status"
              className="px-3 py-1 rounded-full bg-[#FFD60A] text-[#0F0F0F] font-bold"
            >
              {t('report.latestStatusLabel')}: {submittedReport.status}
            </span>
          </div>

          <StatusTimeline currentStatus={submittedReport.status} />

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <Link to={`/track/${submittedReport.id}`}>
              <PillButton variant="yellow" size="sm">
                <span>{t('report.wizard.trackLink')}</span>
                <ArrowRight size={15} aria-hidden="true" />
              </PillButton>
            </Link>
            {user && (
              <Link to="/my-reports">
                <PillButton variant="white" size="sm">
                  {t('report.wizard.myReportsLink')}
                </PillButton>
              </Link>
            )}
            <PillButton variant="white" size="sm" onClick={handleResetWizard}>
              {t('report.wizard.submitAnother')}
            </PillButton>
          </div>
        </section>
      )}

      {/* AI Triage Assessment Card */}
      {aiSuggestion && (
        <section
          aria-labelledby="ai-triage-heading"
          className="rounded-[30px] bg-white dark:bg-[#1C1C1C] p-6 sm:p-7 border border-[#FFD60A]/70 shadow-sm space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h2
              id="ai-triage-heading"
              className="heading-display text-xl text-[#0F0F0F] dark:text-white inline-flex items-center gap-2"
            >
              <Sparkles size={18} className="text-[#0F0F0F] dark:text-[#FFD60A]" aria-hidden="true" />
              {t('report.aiCardTitle')}
            </h2>
            <span className="px-3 py-1 rounded-full bg-[#FFF7CC] text-[#0F0F0F] text-xs font-bold border border-[#FFD60A]">
              {t('report.aiBadge')}
            </span>
          </div>

          <p className="text-xs text-[#5C5C5C] dark:text-[#A3A3A3]">
            {t('report.aiDisclaimer')}
          </p>

          {aiSuggestion.model_status === 'degraded_manual_triage' ? (
            <div
              role="status"
              className="flex items-center gap-2.5 rounded-2xl bg-[#FEF3C7] dark:bg-[#451A03] text-[#92400E] dark:text-[#FCD34D] p-4 text-xs font-semibold"
            >
              <AlertTriangle size={18} aria-hidden="true" />
              <span>{t('report.aiDegradedNotice')}</span>
            </div>
          ) : (
            <div className="space-y-4">
              {aiSuggestion.animal_detected === false && (
                <div
                  role="status"
                  className="rounded-2xl bg-[#F4F4F4] dark:bg-[#262626] p-3.5 text-xs font-medium text-[#5C5C5C] dark:text-[#A3A3A3]"
                >
                  {t('report.aiNoAnimal')}
                </div>
              )}

              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-2xl bg-[#F4F4F4] dark:bg-[#262626] p-3.5">
                  <span className="text-[11px] font-medium text-[#5C5C5C] dark:text-[#A3A3A3] block">
                    {t('report.aiSpecies')}
                  </span>
                  <span className="text-sm font-extrabold text-[#0F0F0F] dark:text-white">
                    {aiSuggestion.species || t('report.aiUnknown')}
                  </span>
                </div>

                <div className="rounded-2xl bg-[#F4F4F4] dark:bg-[#262626] p-3.5">
                  <span className="text-[11px] font-medium text-[#5C5C5C] dark:text-[#A3A3A3] block">
                    {t('report.aiCondition')}
                  </span>
                  <span className="text-sm font-extrabold text-[#0F0F0F] dark:text-white">
                    {aiSuggestion.condition
                      ? t(`report.conditions.${aiSuggestion.condition}`)
                      : t(`report.conditions.${submittedReport?.condition ?? condition}`)}
                  </span>
                </div>

                <div className="rounded-2xl bg-[#F4F4F4] dark:bg-[#262626] p-3.5">
                  <span className="text-[11px] font-medium text-[#5C5C5C] dark:text-[#A3A3A3] block">
                    {t('report.aiSeverity')}
                  </span>
                  <span className="text-sm font-extrabold text-[#0F0F0F] dark:text-white">
                    {formatPercent(aiSuggestion.severity)}
                  </span>
                </div>
              </div>

              <ConfidenceBar
                label={`${aiSuggestion.species || t('report.aiUnknown')} · ${
                  aiSuggestion.condition
                    ? t(`report.conditions.${aiSuggestion.condition}`)
                    : t(`report.conditions.${submittedReport?.condition ?? condition}`)
                }`}
                value={
                  aiSuggestion.condition_confidence ??
                  aiSuggestion.species_confidence ??
                  0.75
                }
                badgeText={t('report.aiConfidence')}
                helperText={t('report.aiDisclaimer')}
              />
            </div>
          )}
        </section>
      )}
    </div>
  );
}
