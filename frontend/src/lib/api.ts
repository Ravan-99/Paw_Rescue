import { supabase } from './supabase';

export type ConditionType = 'injured' | 'sick' | 'abandoned' | 'needs_assistance';

export type TransportMode = 'walking' | 'bike' | 'car' | 'rickshaw';

export interface VolunteerLiveLocationSnapshot {
  case_id: string;
  volunteer_id: string;
  lat: number;
  lng: number;
  heading?: number | null;
  speed?: number | null;
  accuracy?: number | null;
  transport_mode: TransportMode;
  is_paused: boolean;
  arrived_at?: string | null;
  client_ts: string;
  updated_at: string;
}

export interface AssignedVolunteerPublicInfo {
  id: string;
  first_name: string;
  is_verified: boolean;
  role?: string | null;
}

export interface LiveStateResponse {
  report_id: string;
  status: ReportStatus;
  coarse_location: GeoPoint;
  exact_location?: GeoPoint | null;
  assigned_volunteer?: AssignedVolunteerPublicInfo | null;
  live_location?: VolunteerLiveLocationSnapshot | null;
  request_id?: string;
}

export interface LiveLocationUpdatePayload {
  lat: number;
  lng: number;
  heading?: number | null;
  speed?: number | null;
  accuracy?: number | null;
  transport_mode?: TransportMode;
  is_paused?: boolean;
  arrived?: boolean;
  client_ts?: string;
}

export type ReportStatus =
  | 'Pending'
  | 'Accepted'
  | 'In Progress'
  | 'Rescued'
  | 'Cancelled'
  | 'Duplicate';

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
  condition_summary_en?: string | null;
  condition_summary_bn?: string | null;
  equipment_needed?: string[];
  distress_signs?: string[];
  mobility?: string | null;
  species_mismatch_warning?: string | null;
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
  condition_summary_en?: string | null;
  condition_summary_bn?: string | null;
  equipment_needed?: string[];
  distress_signs?: string[];
  mobility?: string | null;
  coarse_location: GeoPoint;
  address_label?: string | null;
  status: string;
  image_urls?: string[];
  escalated_at?: string | null;
  created_at: string;
  updated_at?: string;
}

export interface CreateReportRequest {
  description?: string;
  species?: string;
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

export interface PublicReportsResponse {
  items: PublicReportSummary[];
  page: number;
  per_page: number;
  total: number;
  request_id?: string;
}

export interface VolunteerReportDetail extends PublicReportSummary {
  exact_location: GeoPoint;
  distance_km?: number;
  priority_score?: number;
  duplicate_candidates?: DuplicateCandidate[];
}

export interface NearbyReportsResponse {
  items: VolunteerReportDetail[];
  request_id?: string;
}

export interface AcceptReportResponse {
  report?: VolunteerReportDetail | PublicReportSummary;
  status?: string;
  request_id?: string;
}

export interface VolunteerRegisterRequest {
  role: 'volunteer' | 'organization';
  full_name: string;
  phone?: string;
  organization_name?: string;
  area?: string;
  proof_note?: string;
  language?: 'en' | 'bn';
}

export interface VolunteerProfile {
  id: string;
  role: string;
  full_name: string;
  email?: string | null;
  phone?: string | null;
  organization_name?: string | null;
  area?: string | null;
  proof_note?: string | null;
  is_verified?: boolean;
  is_on_duty?: boolean;
  share_location?: boolean;
  created_at?: string;
}

export interface VolunteerRegisterResponse {
  profile?: VolunteerProfile;
  message?: string;
  request_id?: string;
}

export interface ReverseGeocodeResponse {
  address_label?: string | null;
  display_name?: string | null;
  request_id?: string;
}

export interface UpdateStatusRequest {
  status: ReportStatus;
  note?: string;
}

export interface UpdateStatusResponse {
  report?: VolunteerReportDetail | PublicReportSummary;
  status?: ReportStatus;
  request_id?: string;
}

export type AIFeedbackField = 'species' | 'condition' | 'severity';

export interface AIFeedbackRequest {
  field: AIFeedbackField;
  ai_value: string;
  human_value: string;
}

export interface AIFeedbackResponse {
  feedback?: {
    id?: string;
    report_id: string;
    field: AIFeedbackField;
    ai_value: string;
    human_value: string;
  };
  message?: string;
  request_id?: string;
}

export type DuplicateAction = 'merge' | 'unmerge';

export interface DuplicateConfirmRequest {
  duplicate_of: string;
  action: DuplicateAction;
}

export interface DuplicateConfirmResponse {
  report_id?: string;
  duplicate_of?: string;
  action?: DuplicateAction;
  status?: ReportStatus;
  message?: string;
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

export async function fetchPublicReports(
  status?: string,
  page?: number,
  perPage?: number,
  apiBaseUrl?: string,
): Promise<PublicReportsResponse> {
  const baseUrl = (apiBaseUrl ?? getApiBaseUrl()).replace(/\/+$/, '');
  const params = new URLSearchParams();
  if (status && status !== 'All') {
    params.set('status', status);
  }
  if (typeof page === 'number' && Number.isFinite(page)) {
    params.set('page', String(page));
  }
  if (typeof perPage === 'number' && Number.isFinite(perPage)) {
    params.set('per_page', String(perPage));
  }
  const query = params.toString();
  const url = `${baseUrl}/api/reports${query ? `?${query}` : ''}`;

  const response = await fetch(url, {
    method: 'GET',
  });

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return (await response.json()) as PublicReportsResponse;
}

export async function fetchNearbyReports(
  accessToken: string | null | undefined,
  lat: number,
  lng: number,
  radiusKm?: number,
  apiBaseUrl?: string,
): Promise<NearbyReportsResponse> {
  const baseUrl = (apiBaseUrl ?? getApiBaseUrl()).replace(/\/+$/, '');
  const params = new URLSearchParams({
    lat: String(lat),
    lng: String(lng),
  });
  if (typeof radiusKm === 'number' && Number.isFinite(radiusKm)) {
    params.set('radius_km', String(radiusKm));
  }

  const response = await fetch(`${baseUrl}/api/reports/nearby?${params.toString()}`, {
    method: 'GET',
    headers: buildAuthHeaders(accessToken),
  });

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return (await response.json()) as NearbyReportsResponse;
}

export async function acceptReport(
  accessToken: string | null | undefined,
  reportId: string,
  apiBaseUrl?: string,
): Promise<AcceptReportResponse> {
  const baseUrl = (apiBaseUrl ?? getApiBaseUrl()).replace(/\/+$/, '');
  const response = await fetch(`${baseUrl}/api/reports/${encodeURIComponent(reportId)}/accept`, {
    method: 'POST',
    headers: buildAuthHeaders(accessToken),
  });

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return (await response.json()) as AcceptReportResponse;
}

export async function registerVolunteer(
  accessToken: string | null | undefined,
  payload: VolunteerRegisterRequest,
  apiBaseUrl?: string,
): Promise<VolunteerRegisterResponse> {
  const baseUrl = (apiBaseUrl ?? getApiBaseUrl()).replace(/\/+$/, '');
  const response = await fetch(`${baseUrl}/api/volunteers/register`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...buildAuthHeaders(accessToken),
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return (await response.json()) as VolunteerRegisterResponse;
}

export async function reverseGeocode(
  lat: number,
  lng: number,
  apiBaseUrl?: string,
): Promise<ReverseGeocodeResponse> {
  const baseUrl = (apiBaseUrl ?? getApiBaseUrl()).replace(/\/+$/, '');
  const params = new URLSearchParams({
    lat: String(lat),
    lng: String(lng),
  });
  const response = await fetch(`${baseUrl}/api/geocode/reverse?${params.toString()}`, {
    method: 'GET',
  });

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return (await response.json()) as ReverseGeocodeResponse;
}

export async function updateReportStatus(
  accessToken: string | null | undefined,
  reportId: string,
  status: ReportStatus,
  note?: string,
  apiBaseUrl?: string,
): Promise<UpdateStatusResponse> {
  const baseUrl = (apiBaseUrl ?? getApiBaseUrl()).replace(/\/+$/, '');
  const body: UpdateStatusRequest = { status };
  if (note && note.trim().length > 0) {
    body.note = note.trim();
  }

  const response = await fetch(
    `${baseUrl}/api/reports/${encodeURIComponent(reportId)}/status`,
    {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        ...buildAuthHeaders(accessToken),
      },
      body: JSON.stringify(body),
    },
  );

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return (await response.json()) as UpdateStatusResponse;
}

export async function submitAiFeedback(
  accessToken: string | null | undefined,
  reportId: string,
  payload: AIFeedbackRequest,
  apiBaseUrl?: string,
): Promise<AIFeedbackResponse> {
  const baseUrl = (apiBaseUrl ?? getApiBaseUrl()).replace(/\/+$/, '');
  const response = await fetch(
    `${baseUrl}/api/reports/${encodeURIComponent(reportId)}/ai-feedback`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...buildAuthHeaders(accessToken),
      },
      body: JSON.stringify(payload),
    },
  );

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return (await response.json()) as AIFeedbackResponse;
}

export async function confirmDuplicate(
  accessToken: string | null | undefined,
  reportId: string,
  duplicateOf: string,
  action: DuplicateAction,
  apiBaseUrl?: string,
): Promise<DuplicateConfirmResponse> {
  const baseUrl = (apiBaseUrl ?? getApiBaseUrl()).replace(/\/+$/, '');
  const body: DuplicateConfirmRequest = {
    duplicate_of: duplicateOf,
    action,
  };

  const response = await fetch(
    `${baseUrl}/api/duplicates/${encodeURIComponent(reportId)}/confirm`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...buildAuthHeaders(accessToken),
      },
      body: JSON.stringify(body),
    },
  );

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return (await response.json()) as DuplicateConfirmResponse;
}

export interface GeocodeSearchItem {
  display_name: string;
  lat: number;
  lng: number;
}

export interface GeocodeSearchResponse {
  items: GeocodeSearchItem[];
  request_id?: string;
}

export async function searchGeocode(
  query: string,
  apiBaseUrl?: string,
): Promise<GeocodeSearchResponse> {
  const baseUrl = (apiBaseUrl ?? getApiBaseUrl()).replace(/\/+$/, '');
  const params = new URLSearchParams({ q: query });
  const response = await fetch(
    `${baseUrl}/api/geocode/search?${params.toString()}`,
  );

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return (await response.json()) as GeocodeSearchResponse;
}

export interface ReportDetailResponse {
  report: VolunteerReportDetail | PublicReportSummary;
  request_id?: string;
}

export async function fetchReportById(
  reportId: string,
  accessToken?: string | null,
  apiBaseUrl?: string,
): Promise<VolunteerReportDetail | PublicReportSummary> {
  const baseUrl = (apiBaseUrl ?? getApiBaseUrl()).replace(/\/+$/, '');
  const response = await fetch(
    `${baseUrl}/api/reports/${encodeURIComponent(reportId)}`,
    {
      method: 'GET',
      headers: buildAuthHeaders(accessToken),
    },
  );

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  const data = (await response.json()) as
    | ReportDetailResponse
    | (VolunteerReportDetail | PublicReportSummary);
  if ('report' in data && data.report) {
    return data.report;
  }
  return data as VolunteerReportDetail | PublicReportSummary;
}

export async function fetchMyReports(
  accessToken: string | null | undefined,
  apiBaseUrl?: string,
): Promise<PublicReportsResponse> {
  const baseUrl = (apiBaseUrl ?? getApiBaseUrl()).replace(/\/+$/, '');
  const response = await fetch(`${baseUrl}/api/my-reports`, {
    method: 'GET',
    headers: buildAuthHeaders(accessToken),
  });

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return (await response.json()) as PublicReportsResponse;
}

export async function fetchMyCases(
  accessToken: string | null | undefined,
  apiBaseUrl?: string,
): Promise<NearbyReportsResponse> {
  const baseUrl = (apiBaseUrl ?? getApiBaseUrl()).replace(/\/+$/, '');
  const response = await fetch(`${baseUrl}/api/my-cases`, {
    method: 'GET',
    headers: buildAuthHeaders(accessToken),
  });

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return (await response.json()) as NearbyReportsResponse;
}

export interface VolunteerAvailabilityRequest {
  is_on_duty?: boolean;
  share_location?: boolean;
  lat?: number;
  lng?: number;
}

export async function fetchVolunteerAvailability(
  accessToken: string | null | undefined,
  apiBaseUrl?: string,
): Promise<{ profile?: VolunteerProfile | null; request_id?: string }> {
  const baseUrl = (apiBaseUrl ?? getApiBaseUrl()).replace(/\/+$/, '');
  const response = await fetch(`${baseUrl}/api/volunteers/availability`, {
    method: 'GET',
    headers: buildAuthHeaders(accessToken),
  });

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return (await response.json()) as {
    profile?: VolunteerProfile | null;
    request_id?: string;
  };
}

export async function updateVolunteerAvailability(
  accessToken: string | null | undefined,
  payload: VolunteerAvailabilityRequest,
  apiBaseUrl?: string,
): Promise<{ profile?: VolunteerProfile; request_id?: string }> {
  const baseUrl = (apiBaseUrl ?? getApiBaseUrl()).replace(/\/+$/, '');
  const response = await fetch(`${baseUrl}/api/volunteers/availability`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      ...buildAuthHeaders(accessToken),
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return (await response.json()) as { profile?: VolunteerProfile; request_id?: string };
}

export interface AdminVolunteersResponse {
  items: VolunteerProfile[];
  request_id?: string;
}

export async function fetchAdminVolunteers(
  accessToken: string | null | undefined,
  apiBaseUrl?: string,
): Promise<AdminVolunteersResponse> {
  const baseUrl = (apiBaseUrl ?? getApiBaseUrl()).replace(/\/+$/, '');
  const response = await fetch(`${baseUrl}/api/admin/volunteers`, {
    method: 'GET',
    headers: buildAuthHeaders(accessToken),
  });

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return (await response.json()) as AdminVolunteersResponse;
}

export async function verifyVolunteer(
  accessToken: string | null | undefined,
  profileId: string,
  isVerified: boolean,
  apiBaseUrl?: string,
): Promise<{ profile?: VolunteerProfile; request_id?: string }> {
  const baseUrl = (apiBaseUrl ?? getApiBaseUrl()).replace(/\/+$/, '');
  const response = await fetch(
    `${baseUrl}/api/admin/volunteers/${encodeURIComponent(profileId)}/verify`,
    {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        ...buildAuthHeaders(accessToken),
      },
      body: JSON.stringify({ is_verified: isVerified }),
    },
  );

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return (await response.json()) as { profile?: VolunteerProfile; request_id?: string };
}

export async function removeVolunteer(
  accessToken: string | null | undefined,
  profileId: string,
  apiBaseUrl?: string,
): Promise<{ profile?: VolunteerProfile; removed?: boolean; request_id?: string }> {
  const baseUrl = (apiBaseUrl ?? getApiBaseUrl()).replace(/\/+$/, '');
  const response = await fetch(
    `${baseUrl}/api/admin/volunteers/${encodeURIComponent(profileId)}`,
    {
      method: 'DELETE',
      headers: buildAuthHeaders(accessToken),
    },
  );

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return (await response.json()) as {
    profile?: VolunteerProfile;
    removed?: boolean;
    request_id?: string;
  };
}

export async function deleteAccount(
  accessToken: string | null | undefined,
  apiBaseUrl?: string,
): Promise<{ deleted: boolean }> {
  const baseUrl = (apiBaseUrl ?? getApiBaseUrl()).replace(/\/+$/, '');
  const response = await fetch(`${baseUrl}/api/account`, {
    method: 'DELETE',
    headers: {
      ...buildAuthHeaders(accessToken),
    },
  });

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return (await response.json()) as { deleted: boolean };
}

export async function updateCaseLiveLocation(
  accessToken: string | null | undefined,
  reportId: string,
  payload: LiveLocationUpdatePayload,
  apiBaseUrl?: string,
): Promise<{ live_location: VolunteerLiveLocationSnapshot; request_id?: string }> {
  const baseUrl = (apiBaseUrl ?? getApiBaseUrl()).replace(/\/+$/, '');
  const response = await fetch(
    `${baseUrl}/api/reports/${encodeURIComponent(reportId)}/live-location`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...buildAuthHeaders(accessToken),
      },
      body: JSON.stringify(payload),
    },
  );

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return (await response.json()) as {
    live_location: VolunteerLiveLocationSnapshot;
    request_id?: string;
  };
}

export async function fetchCaseLiveState(
  accessToken: string | null | undefined,
  reportId: string,
  apiBaseUrl?: string,
): Promise<LiveStateResponse> {
  const baseUrl = (apiBaseUrl ?? getApiBaseUrl()).replace(/\/+$/, '');
  const response = await fetch(
    `${baseUrl}/api/reports/${encodeURIComponent(reportId)}/live-state`,
    {
      method: 'GET',
      headers: buildAuthHeaders(accessToken),
    },
  );

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return (await response.json()) as LiveStateResponse;
}

export async function releaseRescueCase(
  accessToken: string | null | undefined,
  reportId: string,
  reason?: string,
  apiBaseUrl?: string,
): Promise<{ id: string; status: string; request_id?: string }> {
  const baseUrl = (apiBaseUrl ?? getApiBaseUrl()).replace(/\/+$/, '');
  const response = await fetch(
    `${baseUrl}/api/reports/${encodeURIComponent(reportId)}/release`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...buildAuthHeaders(accessToken),
      },
      body: JSON.stringify({ reason: reason || undefined }),
    },
  );

  if (!response.ok) {
    throw await parseErrorResponse(response);
  }

  return (await response.json()) as {
    id: string;
    status: string;
    request_id?: string;
  };
}
