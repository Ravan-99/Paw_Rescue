import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../context/AuthContext';
import i18n from '../i18n';
import bnTranslations from '../i18n/bn.json';
import enTranslations from '../i18n/en.json';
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
    const item = await enqueueOfflineReport({
      payload: {
        condition: 'injured',
        description: 'Limping near park gate',
        location: { lat: 23.8103, lng: 90.4125 },
      },
    });

    expect(getQueuedReports()).toHaveLength(1);
    expect(getQueuedReports()[0]?.id).toBe(item.id);

    removeQueuedReport(item.id);
    expect(getQueuedReports()).toHaveLength(0);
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

  it('renders accessible intake form and shows graceful fallback when Web Speech API is absent', () => {
    renderReportPage();

    expect(
      screen.getByRole('heading', { name: /report an animal/i }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/animal photo/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/animal condition/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/description & notes/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/latitude/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/longitude/i)).toBeInTheDocument();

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
    fireEvent.change(screen.getByLabelText(/latitude/i), {
      target: { value: '23.8103' },
    });
    fireEvent.change(screen.getByLabelText(/longitude/i), {
      target: { value: '90.4125' },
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

    fireEvent.change(screen.getByLabelText(/latitude/i), {
      target: { value: '23.8103' },
    });
    fireEvent.change(screen.getByLabelText(/longitude/i), {
      target: { value: '90.4125' },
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
      screen.getByText(/ai triage is currently unavailable/i),
    ).toBeInTheDocument();
  });
});
