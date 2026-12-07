import { describe, expect, it, vi } from 'vitest';
import { fetchRoadRoute, haversineKm } from './routing';

describe('Uber-style road routing helper', () => {
  it('computes reasonable haversine distance in Dhaka', () => {
    const d = haversineKm(
      { lat: 23.777, lng: 90.399 },
      { lat: 23.7465, lng: 90.376 },
    );
    expect(d).toBeGreaterThan(3);
    expect(d).toBeLessThan(6);
  });

  it('uses OSRM road geometry and ETA when available', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          routes: [
            {
              distance: 2400,
              duration: 420,
              geometry: {
                coordinates: [
                  [90.399, 23.777],
                  [90.388, 23.762],
                  [90.376, 23.7465],
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const route = await fetchRoadRoute(
      { lat: 23.777, lng: 90.399 },
      { lat: 23.7465, lng: 90.376 },
    );
    expect(route.isRoadRoute).toBe(true);
    expect(route.distanceKm).toBe(2.4);
    expect(route.durationMin).toBe(7);
    expect(route.points).toHaveLength(3);
    fetchSpy.mockRestore();
  });

  it('falls back gracefully when OSRM fails', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockRejectedValueOnce(new Error('network down'));

    const route = await fetchRoadRoute(
      { lat: 23.777, lng: 90.399 },
      { lat: 23.7465, lng: 90.376 },
    );
    expect(route.isRoadRoute).toBe(false);
    expect(route.points.length).toBeGreaterThanOrEqual(2);
    expect(route.durationMin).toBeGreaterThan(0);
    fetchSpy.mockRestore();
  });
});
