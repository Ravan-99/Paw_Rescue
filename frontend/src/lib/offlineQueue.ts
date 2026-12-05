import {
  ApiError,
  createReport,
  runAiTriage,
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

export interface SyncOfflineReportsResult {
  synced: number;
  failed: number;
  remaining: number;
  responses: CreateReportResponse[];
}

function getStorage(): Storage | null {
  if (typeof window === 'undefined' || !window.localStorage) {
    return null;
  }
  return window.localStorage;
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

  const raw = storage.getItem(OFFLINE_QUEUE_STORAGE_KEY);
  if (!raw) {
    return [];
  }

  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as QueuedReport[]) : [];
  } catch {
    return [];
  }
}

function saveQueuedReports(items: QueuedReport[]): void {
  const storage = getStorage();
  if (!storage) {
    return;
  }
  storage.setItem(OFFLINE_QUEUE_STORAGE_KEY, JSON.stringify(items));
}

export async function enqueueOfflineReport(
  input: EnqueueOfflineReportInput,
): Promise<QueuedReport> {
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
  saveQueuedReports(current);

  return item;
}

export function removeQueuedReport(id: string): void {
  const current = getQueuedReports();
  const next = current.filter((item) => item.id !== id);
  saveQueuedReports(next);
}

export async function syncOfflineReports(
  apiBaseUrl: string,
  accessToken?: string | null,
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

      if (item.imageDataUrl) {
        const imageFile = dataUrlToFile(
          item.imageDataUrl,
          item.imageName ?? 'report-photo.jpg',
          item.imageType ?? 'image/jpeg',
        );

        try {
          triageSuggestion = await runAiTriage({
            image: imageFile,
            lat: item.payload.location.lat,
            lng: item.payload.location.lng,
            accessToken,
            apiBaseUrl,
          });
        } catch (triageErr) {
          // If AI triage returns an HTTP error (e.g. 503 degraded), still submit report
          if (!(triageErr instanceof ApiError)) {
            throw triageErr;
          }
        }
      }

      const created = await createReport({
        payload: item.payload,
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
