import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../context/AuthContext';
import i18n from '../i18n';
import bnTranslations from '../i18n/bn.json';
import enTranslations from '../i18n/en.json';
import * as api from '../lib/api';
import {
  compressImageToLimit,
  ImageCompressionError,
} from '../lib/imageCompression';
import {
  enqueueOfflineReport,
  getQueuedReports,
  removeQueuedReport,
  syncOfflineReports,
} from '../lib/offlineQueue';
import { ReportPage } from './ReportPage';

function collectKeys(obj: Record<string, unknown>, prefix = ''): string[] {
  return Object.entries(obj).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      return collectKeys(value as Record<string, unknown>, path);
    }
    return [path];
  });
}

function renderReportPage() {
  return render(
    <MemoryRouter>
      <AuthProvider>
        <ReportPage />
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe('i18n key parity', () => {
  it('maintains 100% key parity between en.json and bn.json', () => {
    const enKeys = collectKeys(enTranslations).sort();
    const bnKeys = collectKeys(bnTranslations).sort();
    expect(bnKeys).toEqual(enKeys);
  });
});

describe('imageCompression', () => {
  it('rejects unsupported MIME types with ImageCompressionError', async () => {
    const gifFile = new File(['gif-bytes'], 'anim.gif', { type: 'image/gif' });
    await expect(compressImageToLimit(gifFile)).rejects.toMatchObject({
      name: 'ImageCompressionError',
      code: 'UNSUPPORTED_TYPE',
    });
    await expect(compressImageToLimit(gifFile)).rejects.toBeInstanceOf(
      ImageCompressionError,
    );
  });

  it('returns supported files already under maxBytes unchanged', async () => {
    const smallJpeg = new File([new Uint8Array(1024)], 'dog.jpg', {
      type: 'image/jpeg',
    });
    const result = await compressImageToLimit(smallJpeg, 1048576);
    expect(result).toBe(smallJpeg);
  });
});

describe('offlineQueue', () => {
  beforeEach(() => {
    window.localStorage.clear();
    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      value: true,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('enqueues, reads, and removes reports in localStorage', async () => {
    const result = await enqueueOfflineReport({
      payload: {
        condition: 'injured',
        description: 'Limping near park gate',
        location: { lat: 23.8103, lng: 90.4125 },
      },
    });

    expect(result.saved).toBe(true);
    expect(result.item).toBeDefined();
    expect(getQueuedReports()).toHaveLength(1);
    expect(getQueuedReports()[0]?.id).toBe(result.item?.id);

    removeQueuedReport(result.item!.id);
    expect(getQueuedReports()).toHaveLength(0);
  });

  it('handles localStorage SecurityError gracefully in getQueuedReports and enqueueOfflineReport', async () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('Access denied', 'SecurityError');
    });

    expect(getQueuedReports()).toEqual([]);

    const result = await enqueueOfflineReport({
      payload: {
        condition: 'injured',
        location: { lat: 23.8103, lng: 90.4125 },
      },
    });

    expect(result.saved).toBe(false);
    expect(result.error).toBeDefined();
  });

  it('keeps queued item when uploadDataUrl fails or returns empty, and sets storage_path when upload succeeds', async () => {
    await enqueueOfflineReport({
      payload: {
        condition: 'injured',
        location: { lat: 23.8103, lng: 90.4125 },
      },
      imageDataUrl: 'data:image/jpeg;base64,AAAA',
      imageName: 'dog.jpg',
      imageType: 'image/jpeg',
    });

    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const emptyUploadResult = await syncOfflineReports(
      'http://localhost:5000',
      'token-abc',
      {
        uploadDataUrl: async () => undefined,
      },
    );
    expect(emptyUploadResult.synced).toBe(0);
    expect(emptyUploadResult.failed).toBe(1);
    expect(emptyUploadResult.remaining).toBe(1);
    expect(getQueuedReports()).toHaveLength(1);
    expect(fetchMock).not.toHaveBeenCalled();

    // Triage fails with network TypeError, upload succeeds -> falls back to degraded_manual_triage and still creates report with storage_path
    fetchMock
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            report: {
              id: 'rep-with-photo',
              condition: 'injured',
              status: 'Pending',
              coarse_location: { lat: 23.8103, lng: 90.4125 },
              created_at: '2026-12-05T18:20:00Z',
            },
            ai_triage: {
              is_ai_suggestion: true,
              model_status: 'degraded_manual_triage',
            },
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        ),
      );

    const successResult = await syncOfflineReports(
      'http://localhost:5000',
      'token-abc',
      {
        uploadDataUrl: async () => 'user-1/dog.jpg',
      },
    );
    expect(successResult.synced).toBe(1);
    expect(successResult.failed).toBe(0);
    expect(successResult.remaining).toBe(0);
    expect(getQueuedReports()).toHaveLength(0);

    const createCall = fetchMock.mock.calls[1];
    expect(createCall?.[0]).toBe('http://localhost:5000/api/reports');
    const submittedBody = JSON.parse(String(createCall?.[1]?.body)) as {
      storage_path?: string;
    };
    expect(submittedBody.storage_path).toBe('user-1/dog.jpg');
  });

  it('does not sync while offline, then replays and clears queue when online', async () => {
    await enqueueOfflineReport({
      payload: {
        condition: 'sick',
        description: 'Cat needs help',
        location: { lat: 23.75, lng: 90.38 },
      },
    });

    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      value: false,
    });

    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const offlineResult = await syncOfflineReports('http://localhost:5000');
    expect(offlineResult.synced).toBe(0);
    expect(offlineResult.remaining).toBe(1);
    expect(fetchMock).not.toHaveBeenCalled();

    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      value: true,
    });

    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          report: {
            id: 'rep-123',
            condition: 'sick',
            status: 'Pending',
            coarse_location: { lat: 23.75, lng: 90.38 },
            created_at: '2026-12-05T18:00:00Z',
          },
          ai_triage: {
            is_ai_suggestion: true,
            model_status: 'ok',
            species: 'cat',
            severity: 0.6,
            condition_confidence: 0.85,
          },
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const onlineResult = await syncOfflineReports(
      'http://localhost:5000',
      'token-abc',
    );
    expect(onlineResult.synced).toBe(1);
    expect(onlineResult.failed).toBe(0);
    expect(onlineResult.remaining).toBe(0);
    expect(getQueuedReports()).toHaveLength(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('ReportPage', () => {
  beforeEach(async () => {
    window.localStorage.clear();
    await i18n.changeLanguage('en');
    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      value: true,
    });
    delete (window as unknown as Record<string, unknown>).SpeechRecognition;
    delete (window as unknown as Record<string, unknown>)
      .webkitSpeechRecognition;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

function pinLocationViaGps(lat = 23.8103, lng = 90.4125) {
  vi.spyOn(api, 'reverseGeocode').mockResolvedValue({ address_label: null });
  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: {
      getCurrentPosition: (success: PositionCallback) => {
        success({
          coords: {
            latitude: lat,
            longitude: lng,
            accuracy: 10,
            altitude: null,
            altitudeAccuracy: null,
            heading: null,
            speed: null,
            toJSON: () => ({}),
          },
          timestamp: Date.now(),
          toJSON: () => ({}),
        } as GeolocationPosition);
      },
    },
  });
  fireEvent.click(screen.getByRole('button', { name: /use my gps/i }));
}

  it('renders accessible intake form and shows graceful fallback when Web Speech API is absent', () => {
    renderReportPage();

    expect(
      screen.getByRole('heading', { name: /report an animal/i }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/animal photo/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/animal condition/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/description & notes/i)).toBeInTheDocument();
    expect(
      screen.getByPlaceholderText(/search area or landmark/i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /use my gps/i }),
    ).toBeInTheDocument();

    const voiceButton = screen.getByRole('button', {
      name: /voice input \(en-us\)/i,
    });
    expect(voiceButton).toBeDisabled();
    expect(
      screen.getByText(/voice input is not supported in this browser/i),
    ).toBeInTheDocument();
  });

  it('submits report online and displays AI suggestion card', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          report: {
            id: 'rep-online-1',
            condition: 'injured',
            status: 'Pending',
            coarse_location: { lat: 23.81, lng: 90.41 },
            created_at: '2026-12-05T18:10:00Z',
          },
          ai_triage: {
            is_ai_suggestion: true,
            model_status: 'ok',
            animal_detected: true,
            species: 'dog',
            species_confidence: 0.92,
            condition: 'injured',
            condition_confidence: 0.88,
            severity: 0.75,
          },
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    renderReportPage();

    fireEvent.change(screen.getByLabelText(/animal condition/i), {
      target: { value: 'injured' },
    });
    fireEvent.change(screen.getByLabelText(/description & notes/i), {
      target: { value: 'Injured stray dog near lake' },
    });
    pinLocationViaGps(23.8103, 90.4125);

    fireEvent.click(screen.getByRole('button', { name: /04 review & ai brief/i }));

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /submit rescue report/i }),
      ).toBeInTheDocument();
    });

    fireEvent.click(
      screen.getByRole('button', { name: /submit rescue report/i }),
    );

    await waitFor(() => {
      expect(screen.getByText('AI suggestion')).toBeInTheDocument();
    });

    expect(screen.getByText('dog')).toBeInTheDocument();
    expect(screen.getByText('75%')).toBeInTheDocument();
    expect(screen.getByText('88%')).toBeInTheDocument();
  });

  it('queues report offline and syncs when back online', async () => {
    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      value: false,
    });

    renderReportPage();

    pinLocationViaGps(23.8103, 90.4125);

    fireEvent.click(screen.getByRole('button', { name: /04 review & ai brief/i }));

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /save to offline queue/i }),
      ).toBeInTheDocument();
    });

    fireEvent.click(
      screen.getByRole('button', { name: /save to offline queue/i }),
    );

    await waitFor(() => {
      expect(screen.getByText(/1 report\(s\) queued offline/i)).toBeInTheDocument();
    });

    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          report: {
            id: 'rep-synced-1',
            condition: 'injured',
            status: 'Pending',
            coarse_location: { lat: 23.81, lng: 90.41 },
            created_at: '2026-12-05T18:15:00Z',
          },
          ai_triage: {
            is_ai_suggestion: true,
            model_status: 'degraded_manual_triage',
          },
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      value: true,
    });
    fireEvent(window, new Event('online'));

    const syncButton = screen.getByRole('button', { name: /sync now/i });
    expect(syncButton).toBeEnabled();
    fireEvent.click(syncButton);

    await waitFor(() => {
      expect(screen.getByText(/synced 1 queued report\(s\)/i)).toBeInTheDocument();
    });
    expect(
      screen.getAllByText(/ai triage is currently unavailable/i).length,
    ).toBeGreaterThan(0);
  });

  it('stops before createReport and retains photo when storagePath upload returns empty', async () => {
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: vi.fn(() => 'blob:mock-preview'),
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      value: vi.fn(),
    });
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          is_ai_suggestion: true,
          model_status: 'degraded_manual_triage',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    renderReportPage();

    const fileInput = screen.getByLabelText(/animal photo/i) as HTMLInputElement;
    const smallFile = new File([new Uint8Array(512)], 'cat.jpg', {
      type: 'image/jpeg',
    });
    fireEvent.change(fileInput, { target: { files: [smallFile] } });

    await waitFor(() => {
      expect(screen.getByAltText(/preview of uploaded animal photo/i)).toBeInTheDocument();
    });

    pinLocationViaGps(23.8103, 90.4125);

    fireEvent.click(screen.getByRole('button', { name: /04 review & ai brief/i }));

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /submit rescue report/i }),
      ).toBeInTheDocument();
    });

    fireEvent.click(
      screen.getByRole('button', { name: /submit rescue report/i }),
    );

    await waitFor(() => {
      expect(screen.getByText(/could not upload the photo/i)).toBeInTheDocument();
    });

    expect(
      fetchMock.mock.calls.some((call) => String(call[0]).includes('/api/reports')),
    ).toBe(false);
    expect(screen.getByAltText(/preview of uploaded animal photo/i)).toBeInTheDocument();
  });

  it('falls back to degraded_manual_triage and still submits createReport when triage throws TypeError', async () => {
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: vi.fn(() => 'blob:mock-preview'),
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      value: vi.fn(),
    });

    vi.spyOn(api, 'uploadReportImage').mockResolvedValueOnce('user-1/cat.jpg');
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('NetworkError when attempting to fetch'))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            report: {
              id: 'rep-degraded-1',
              condition: 'injured',
              status: 'Pending',
              coarse_location: { lat: 23.8103, lng: 90.4125 },
              created_at: '2026-12-05T18:30:00Z',
            },
            ai_triage: {
              is_ai_suggestion: true,
              model_status: 'degraded_manual_triage',
            },
          }),
          { status: 201, headers: { 'Content-Type': 'application/json' } },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    renderReportPage();

    const fileInput = screen.getByLabelText(/animal photo/i) as HTMLInputElement;
    const smallFile = new File([new Uint8Array(512)], 'cat.jpg', {
      type: 'image/jpeg',
    });
    fireEvent.change(fileInput, { target: { files: [smallFile] } });

    await waitFor(() => {
      expect(screen.getByAltText(/preview of uploaded animal photo/i)).toBeInTheDocument();
    });

    pinLocationViaGps(23.8103, 90.4125);

    fireEvent.click(screen.getByRole('button', { name: /04 review & ai brief/i }));

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /submit rescue report/i }),
      ).toBeInTheDocument();
    });

    fireEvent.click(
      screen.getByRole('button', { name: /submit rescue report/i }),
    );

    await waitFor(() => {
      expect(
        screen.getByText(/rescue report submitted successfully \(id: rep-degraded-1\)/i),
      ).toBeInTheDocument();
    });

    expect(
      screen.getAllByText(/ai triage is currently unavailable/i).length,
    ).toBeGreaterThan(0);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not crash ReportPage when localStorage throws SecurityError', async () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('Access denied', 'SecurityError');
    });
    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      value: false,
    });

    renderReportPage();

    pinLocationViaGps(23.8103, 90.4125);

    fireEvent.click(screen.getByRole('button', { name: /04 review & ai brief/i }));

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /save to offline queue/i }),
      ).toBeInTheDocument();
    });

    fireEvent.click(
      screen.getByRole('button', { name: /save to offline queue/i }),
    );

    await waitFor(() => {
      expect(
        screen.getByText(/could not save report to offline storage/i),
      ).toBeInTheDocument();
    });
  });

  it('searches area/landmark and pins selected location without raw coordinate inputs', async () => {
    vi.spyOn(api, 'searchGeocode').mockResolvedValueOnce({
      items: [
        {
          display_name: 'Dhanmondi 27, Dhaka, Bangladesh',
          lat: 23.751,
          lng: 90.376,
        },
      ],
    });

    renderReportPage();

    fireEvent.change(screen.getByPlaceholderText(/search area or landmark/i), {
      target: { value: 'Dhanmondi 27' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^search$/i }));

    const resultBtn = await screen.findByRole('button', {
      name: /dhanmondi 27, dhaka, bangladesh/i,
    });
    fireEvent.click(resultBtn);

    expect(screen.getByText(/location pinned on map/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/landmark \/ address/i)).toHaveValue(
      'Dhanmondi 27, Dhaka, Bangladesh',
    );
  });

  it('shows AI Rescue Brief and species mismatch warning without overwriting reporter choice in step 4', async () => {
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: vi.fn(() => 'blob:mock-preview'),
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      value: vi.fn(),
    });
    vi.spyOn(api, 'runAiTriage').mockResolvedValueOnce({
      is_ai_suggestion: true,
      model_status: 'ok',
      animal_detected: true,
      species: 'Dog',
      species_confidence: 0.91,
      condition: 'injured',
      condition_confidence: 0.87,
      severity: 0.8,
      condition_summary_en: 'Limping street dog with paw wound.',
      equipment_needed: ['Leash', 'Carrier'],
    });

    renderReportPage();

    const fileInput = screen.getByLabelText(/animal photo/i) as HTMLInputElement;
    fireEvent.change(fileInput, {
      target: {
        files: [new File([new Uint8Array(512)], 'animal.jpg', { type: 'image/jpeg' })],
      },
    });
    await waitFor(() => {
      expect(screen.getByAltText(/preview of uploaded animal photo/i)).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/animal species/i), {
      target: { value: 'Cat' },
    });

    fireEvent.click(screen.getByRole('button', { name: /review with ai/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/limping street dog with paw wound/i),
      ).toBeInTheDocument();
    });
    expect(screen.getByText(/ai noticed dog, while you selected cat/i)).toBeInTheDocument();
    expect(screen.getByText('Leash')).toBeInTheDocument();
    expect(screen.getByLabelText(/animal species/i)).toHaveValue('Cat');
  });
});
