import { supabase } from './supabase';

export type ConditionType = 'injured' | 'sick' | 'abandoned' | 'needs_assistance';

export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface DuplicateCandidate {
  report_id: string;
  similarity: number;
  distance_m: number;
}

export interface AITriageSuggestion {
  is_ai_suggestion: true;
  model_status: 'ok' | 'degraded_manual_triage';
  animal_detected?: boolean | null;
  species?: string | null;
  species_confidence?: number | null;
  condition?: ConditionType | null;
  condition_confidence?: number | null;
  severity?: number | null;
  duplicate_candidates?: DuplicateCandidate[];
}

export interface PublicReportSummary {
  id: string;
  description?: string;
  species?: string | null;
  condition: ConditionType;
  severity?: number | null;
  ai_confidence?: number | null;
  is_ai_suggestion?: boolean;
  coarse_location: GeoPoint;
  address_label?: string | null;
  status: string;
  image_urls?: string[];
  created_at: string;
}

export interface CreateReportRequest {
  description?: string;
  condition: ConditionType;
  location: GeoPoint;
  address_label?: string;
  storage_path?: string;
  run_ai_triage?: boolean;
}

export interface CreateReportResponse {
  report: PublicReportSummary;
  ai_triage: AITriageSuggestion;
  request_id?: string;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export function getApiBaseUrl(): string {
  const configured = import.meta.env.VITE_API_BASE_URL?.trim();
  const base = configured && configured.length > 0 ? configured : 'http://localhost:5000';
  return base.replace(/\/+$/, '');
}

function buildAuthHeaders(accessToken?: string | null): Record<string, string> {
  const headers: Record<string, string> = {};
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
  return headers;
}

async function parseErrorResponse(response: Response): Promise<ApiError> {
  let message = `Request failed with status ${response.status}`;
  let code: string | undefined;

  try {
    const data = (await response.json()) as {
      error?: { code?: string; message?: string };
      message?: string;
    };
    if (data?.error?.message) {
      message = data.error.message;
      code = data.error.code;
    } else if (data?.message) {
      message = data.message;
    }
  } catch {
    // Ignore JSON parse errors on non-JSON error responses
  }

  return new ApiError(message, response.status, code);
}

export async function uploadReportImage(
  file: File,
  userId?: string | null,
): Promise<string | undefined> {
  if (!supabase || !userId) {
    return undefined;
  }

  const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
  const uniqueId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const path = `${userId}/${uniqueId}.${ext}`;

  const { error } = await supabase.storage.from('report-images').upload(path, file, {
    contentType: file.type,
    upsert: false,
  });

  if (error) {
    return undefined;
  }

  return path;
}

export async function runAiTriage(params: {
  image: File;
  lat?: number;
  lng?: number;
  accessToken?: string | null;
  apiBaseUrl?: string;
}): Promise<AITriageSuggestion> {
  const baseUrl = (params.apiBaseUrl ?? getApiBaseUrl()).replace(/\/+$/, '');
  const formData = new FormData();
  formData.append('image', params.image);
  if (typeof params.lat === 'number' && Number.isFinite(params.lat)) {
    formData.append('lat', String(params.lat));
  }
  if (typeof params.lng === 'number' && Number.isFinite(params.lng)) {
    formData.append('lng', String(params.lng));
  }

  const response = await fetch(`${baseUrl}/api/triage`, {
    method: 'POST',
    headers: buildAuthHeaders(params.accessToken),
    body: formData,
  });

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return (await response.json()) as AITriageSuggestion;
}

export async function createReport(params: {
  payload: CreateReportRequest;
  accessToken?: string | null;
  apiBaseUrl?: string;
}): Promise<CreateReportResponse> {
  const baseUrl = (params.apiBaseUrl ?? getApiBaseUrl()).replace(/\/+$/, '');
  const response = await fetch(`${baseUrl}/api/reports`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...buildAuthHeaders(params.accessToken),
    },
    body: JSON.stringify(params.payload),
  });

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return (await response.json()) as CreateReportResponse;
}
