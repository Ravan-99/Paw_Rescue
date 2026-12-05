import {
  createReport,
  runAiTriage,
  uploadReportImage,
  type ConditionType,
  type CreateReportResponse,
  type GeoPoint,
} from './api';

export const OFFLINE_QUEUE_STORAGE_KEY = 'pawrescue_offline_reports_v1';

export interface OfflineReportPayload {
  condition: ConditionType;
  description?: string;
  location: GeoPoint;
  address_label?: string;
  storage_path?: string;
  run_ai_triage?: boolean;
}

export interface QueuedReport {
  id: string;
  createdAt: string;
  payload: OfflineReportPayload;
  imageDataUrl?: string;
  imageName?: string;
  imageType?: string;
}

export interface EnqueueOfflineReportInput {
  payload: OfflineReportPayload;
  imageFile?: File | null;
  imageDataUrl?: string;
  imageName?: string;
  imageType?: string;
}

export interface EnqueueOfflineReportResult {
  saved: boolean;
  item?: QueuedReport;
  error?: string;
}

export interface SyncOfflineReportsOptions {
  uploadDataUrl?: (
    dataUrl: string,
    fileName: string,
    mimeType?: string,
  ) => Promise<string | undefined>;
  userId?: string | null;
}

export interface SyncOfflineReportsResult {
  synced: number;
  failed: number;
  remaining: number;
  responses: CreateReportResponse[];
}

function getStorage(): Storage | null {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `offline-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to read file as data URL.'));
      }
    };
    reader.onerror = () => {
      reject(reader.error ?? new Error('Failed to read file as data URL.'));
    };
    reader.readAsDataURL(file);
  });
}

export function dataUrlToFile(
  dataUrl: string,
  fileName = 'report-photo.jpg',
  fallbackMimeType = 'image/jpeg',
): File {
  const [header, base64Data = ''] = dataUrl.split(',');
  const mimeMatch = header?.match(/data:([^;]+);base64/i);
  const mimeType = mimeMatch?.[1] || fallbackMimeType;

  const binary = atob(base64Data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }

  return new File([bytes], fileName, { type: mimeType });
}

export function getQueuedReports(): QueuedReport[] {
  const storage = getStorage();
  if (!storage) {
    return [];
  }

  try {
    const raw = storage.getItem(OFFLINE_QUEUE_STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as QueuedReport[]) : [];
  } catch {
    return [];
  }
}

function saveQueuedReports(items: QueuedReport[]): { saved: boolean; error?: string } {
  const storage = getStorage();
  if (!storage) {
    return { saved: false, error: 'Local storage is unavailable.' };
  }
  try {
    storage.setItem(OFFLINE_QUEUE_STORAGE_KEY, JSON.stringify(items));
    return { saved: true };
  } catch (err) {
    return {
      saved: false,
      error: err instanceof Error ? err.message : 'Failed to save to local storage.',
    };
  }
}

export async function enqueueOfflineReport(
  input: EnqueueOfflineReportInput,
): Promise<EnqueueOfflineReportResult> {
  try {
    let imageDataUrl = input.imageDataUrl;
    let imageName = input.imageName;
    let imageType = input.imageType;

    if (input.imageFile) {
      imageDataUrl = await fileToDataUrl(input.imageFile);
      imageName = input.imageFile.name;
      imageType = input.imageFile.type;
    }

    const item: QueuedReport = {
      id: generateId(),
      createdAt: new Date().toISOString(),
      payload: input.payload,
      ...(imageDataUrl ? { imageDataUrl, imageName, imageType } : {}),
    };

    const current = getQueuedReports();
    current.push(item);
    const saveResult = saveQueuedReports(current);
    if (!saveResult.saved) {
      return { saved: false, error: saveResult.error };
    }

    return { saved: true, item };
  } catch (err) {
    return {
      saved: false,
      error: err instanceof Error ? err.message : 'Failed to queue offline report.',
    };
  }
}

export function removeQueuedReport(id: string): void {
  const current = getQueuedReports();
  const next = current.filter((item) => item.id !== id);
  saveQueuedReports(next);
}

export async function syncOfflineReports(
  apiBaseUrl: string,
  accessToken?: string | null,
  options?: SyncOfflineReportsOptions,
): Promise<SyncOfflineReportsResult> {
  const queue = getQueuedReports();

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      synced: 0,
      failed: 0,
      remaining: queue.length,
      responses: [],
    };
  }

  let synced = 0;
  let failed = 0;
  const responses: CreateReportResponse[] = [];

  for (const item of queue) {
    try {
      let triageSuggestion = undefined;
      let storagePath = item.payload.storage_path;

      if (item.imageDataUrl) {
        const fileName = item.imageName ?? 'report-photo.jpg';
        const mimeType = item.imageType ?? 'image/jpeg';
        const imageFile = dataUrlToFile(item.imageDataUrl, fileName, mimeType);

        if (!storagePath) {
          if (options?.uploadDataUrl) {
            storagePath = await options.uploadDataUrl(
              item.imageDataUrl,
              fileName,
              mimeType,
            );
            if (!storagePath) {
              throw new Error('Failed to upload queued report image.');
            }
          } else if (options?.userId !== undefined) {
            storagePath = await uploadReportImage(imageFile, options.userId);
            if (!storagePath) {
              throw new Error('Failed to upload queued report image.');
            }
          }
        }

        try {
          triageSuggestion = await runAiTriage({
            image: imageFile,
            lat: item.payload.location.lat,
            lng: item.payload.location.lng,
            accessToken,
            apiBaseUrl,
          });
        } catch {
          // Any triage transport/API failure falls back to degraded manual triage
          triageSuggestion = {
            is_ai_suggestion: true,
            model_status: 'degraded_manual_triage' as const,
          };
        }
      }

      const payloadToSubmit: OfflineReportPayload = storagePath
        ? { ...item.payload, storage_path: storagePath }
        : item.payload;

      const created = await createReport({
        payload: payloadToSubmit,
        accessToken,
        apiBaseUrl,
      });

      const mergedResponse: CreateReportResponse = triageSuggestion
        ? { ...created, ai_triage: created.ai_triage ?? triageSuggestion }
        : created;

      removeQueuedReport(item.id);
      responses.push(mergedResponse);
      synced += 1;
    } catch {
      failed += 1;
    }
  }

  return {
    synced,
    failed,
    remaining: getQueuedReports().length,
    responses,
  };
}
