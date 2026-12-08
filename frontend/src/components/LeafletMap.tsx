import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { GeoPoint } from '../lib/api';

export interface LeafletMapMarker {
  id: string;
  lat: number;
  lng: number;
  title: string;
  subtitle?: string;
  status?: string;
  color?: string;
  species?: string | null;
  severity?: number | null;
  isCoarse?: boolean;
  isPulsing?: boolean;
  coarseRadiusMeters?: number;
}

export interface LiveVolunteerBeacon {
  lat: number;
  lng: number;
  heading?: number | null;
  label?: string;
  isStale?: boolean;
  isPaused?: boolean;
  transportMode?: string;
}

export interface LeafletMapProps {
  center?: GeoPoint;
  zoom?: number;
  markers?: LeafletMapMarker[];
  selectedLocation?: GeoPoint | null;
  onLocationSelect?: (lat: number, lng: number) => void;
  onMarkerClick?: (markerId: string) => void;
  activeMarkerId?: string | null;
  routePoints?: GeoPoint[];
  routeIsApprox?: boolean;
  userLocation?: GeoPoint | null;
  liveBeacon?: LiveVolunteerBeacon | null;
  radarCenter?: GeoPoint | null;
  radarRadiusMeters?: number;
  fitBoundsPoints?: GeoPoint[] | null;
  fitPaddingTop?: number;
  fitPaddingBottom?: number;
  autoFollow?: boolean;
  onUserPan?: () => void;
  clusterMarkers?: boolean;
  variant?: 'light' | 'dark';
  ariaLabel?: string;
  height?: string;
  interactiveHint?: string;
  className?: string;
}

const DEFAULT_CENTER: GeoPoint = { lat: 23.8103, lng: 90.4125 };

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isFiniteCoord(pt: { lat: number; lng: number } | null | undefined): pt is { lat: number; lng: number } {
  return Boolean(pt && Number.isFinite(pt.lat) && Number.isFinite(pt.lng));
}

function getMarkerColor(marker: LeafletMapMarker): string {
  if (marker.status === 'Rescued') return '#0F766E';
  if (marker.status === 'Cancelled') return '#64748B';
  if (marker.color) return marker.color;
  if (typeof marker.severity === 'number') {
    if (marker.severity >= 0.85) return '#DC2626';
    if (marker.severity >= 0.65) return '#EA580C';
    if (marker.severity >= 0.35) return '#F59E0B';
    return '#16A34A';
  }
  switch (marker.status) {
    case 'Pending':
      return '#DC2626';
    case 'Accepted':
      return '#EA580C';
    case 'In Progress':
      return '#0F766E';
    default:
      return '#0F0F0F';
  }
}

function getSpeciesGlyphSvg(species?: string | null): string {
  const s = (species ?? '').toLowerCase();
  if (s.includes('cat') || s.includes('বিড়াল')) {
    return `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="white" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5c.67 0 1.35.09 2 .26 1.78-2 5.03-2.84 6.42-2.26 1.4.58-.42 7-.42 7 .57 1.07 1 2.24 1 3.44C21 17.9 16.97 21 12 21s-9-3-9-7.56c0-1.25.5-2.4 1-3.44 0 0-1.89-6.42-.5-7 1.39-.58 4.72.23 6.5 2.23A9.04 9.04 0 0 1 12 5Z"/><path d="M8 14v.5"/><path d="M16 14v.5"/><path d="M11.25 16.25h1.5L12 17l-.75-.75Z"/></svg>`;
  }
  if (s.includes('bird') || s.includes('পাখি')) {
    return `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="white" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 7h.01"/><path d="M3.4 18H12a8 8 0 0 0 8-8V7a4 4 0 0 0-7.28-2.3L2 20"/><path d="m20 7 2 .5-2 .5"/></svg>`;
  }
  return `<svg viewBox="0 0 24 24" width="14" height="14" fill="white" aria-hidden="true"><circle cx="7" cy="9" r="2"/><circle cx="12" cy="7" r="2"/><circle cx="17" cy="9" r="2"/><path d="M12 12c-2.6 0-5 2-5 4.4C7 18.2 8.6 19 12 19s5-.8 5-2.6C17 14 14.6 12 12 12z"/></svg>`;
}

function createTileLayer(variant: 'light' | 'dark'): L.TileLayer {
  const cartoKey = import.meta.env.VITE_CARTO_API_KEY?.trim();
  if (cartoKey) {
    const style = variant === 'dark' ? 'dark_all' : 'light_all';
    return L.tileLayer(
      `https://{s}.basemaps.cartocdn.com/${style}/{z}/{x}/{y}{r}.png?key=${encodeURIComponent(cartoKey)}`,
      {
        attribution: '&copy; OpenStreetMap contributors, &copy; CARTO',
        subdomains: 'abcd',
        maxZoom: 20,
      },
    );
  }
  return L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; OpenStreetMap contributors',
    maxZoom: 19,
  });
}

function buildCaseMarkerIcon(marker: LeafletMapMarker, isActive: boolean): L.DivIcon {
  const color = getMarkerColor(marker);
  const pulse =
    (marker.isPulsing || (typeof marker.severity === 'number' && marker.severity >= 0.85)) &&
    marker.status !== 'Rescued' &&
    marker.status !== 'Cancelled';
  const size = isActive ? 38 : 32;
  const ring = isActive
    ? `<span style="position:absolute;inset:-6px;border-radius:9999px;border:3px solid #FFD60A;box-shadow:0 0 0 2px #0F0F0F;"></span>`
    : '';
  const pulseHtml = pulse
    ? `<span class="paw-pulse-ring" style="position:absolute;inset:-7px;border-radius:9999px;background:${color};opacity:0.45;"></span>`
    : '';
  const glyph = getSpeciesGlyphSvg(marker.species);

  return L.divIcon({
    className: 'paw-case-marker-icon',
    html: `<div style="position:relative;width:${size}px;height:${size}px;display:flex;align-items:center;justify-content:center;">
      ${pulseHtml}
      ${ring}
      <div style="position:relative;width:${size}px;height:${size}px;border-radius:9999px;background:${color};border:2.5px solid #ffffff;box-shadow:0 4px 12px rgba(15,15,15,0.35);display:flex;align-items:center;justify-content:center;">
        ${glyph}
      </div>
    </div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

function buildVolunteerBeaconIcon(beacon: LiveVolunteerBeacon): L.DivIcon {
  const dimmed = Boolean(beacon.isStale || beacon.isPaused);
  const heading =
    typeof beacon.heading === 'number' && Number.isFinite(beacon.heading)
      ? beacon.heading
      : 0;
  const opacity = dimmed ? '0.52' : '1';
  const pulse =
    !dimmed
      ? `<span class="paw-pulse-ring" style="position:absolute;inset:-10px;border-radius:9999px;background:rgba(255,214,10,0.42);"></span>`
      : '';

  return L.divIcon({
    className: 'paw-volunteer-beacon-icon',
    html: `<div style="position:relative;width:44px;height:44px;display:flex;align-items:center;justify-content:center;opacity:${opacity};transition:opacity 200ms ease;">
      ${pulse}
      <div style="position:absolute;inset:0;transform:rotate(${heading}deg);transition:transform 250ms linear;pointer-events:none;">
        <svg viewBox="0 0 44 44" width="44" height="44" aria-hidden="true">
          <defs>
            <linearGradient id="pawHeadingCone" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#FFD60A" stop-opacity="0.55"/>
              <stop offset="100%" stop-color="#FFD60A" stop-opacity="0"/>
            </linearGradient>
          </defs>
          <path d="M22 2 L32 20 L12 20 Z" fill="url(#pawHeadingCone)" />
        </svg>
      </div>
      <div style="position:relative;width:32px;height:32px;border-radius:9999px;background:#FFD60A;border:3px solid #0F0F0F;box-shadow:0 6px 16px rgba(15,15,15,0.38);display:flex;align-items:center;justify-content:center;">
        <div style="transform:rotate(${heading}deg);display:flex;align-items:center;justify-content:center;">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="#0F0F0F" aria-hidden="true">
            <path d="M12 3l6.5 15.5L12 15.2l-6.5 3.3L12 3z"/>
          </svg>
        </div>
      </div>
    </div>`,
    iconSize: [44, 44],
    iconAnchor: [22, 22],
  });
}

interface MarkerCluster {
  lat: number;
  lng: number;
  markers: LeafletMapMarker[];
}

function clusterByPixelGrid(
  map: L.Map,
  markers: LeafletMapMarker[],
  cellSizePx = 54,
): MarkerCluster[] {
  const buckets = new Map<string, MarkerCluster>();
  for (const m of markers) {
    const pt = map.latLngToContainerPoint([m.lat, m.lng]);
    const gx = Math.floor(pt.x / cellSizePx);
    const gy = Math.floor(pt.y / cellSizePx);
    const key = `${gx}:${gy}`;
    const existing = buckets.get(key);
    if (!existing) {
      buckets.set(key, { lat: m.lat, lng: m.lng, markers: [m] });
    } else {
      const count = existing.markers.length + 1;
      existing.lat = (existing.lat * existing.markers.length + m.lat) / count;
      existing.lng = (existing.lng * existing.markers.length + m.lng) / count;
      existing.markers.push(m);
    }
  }
  return Array.from(buckets.values());
}

export function LeafletMap({
  center = DEFAULT_CENTER,
  zoom = 13,
  markers = [],
  selectedLocation = null,
  onLocationSelect,
  onMarkerClick,
  activeMarkerId = null,
  routePoints = [],
  routeIsApprox = false,
  userLocation = null,
  liveBeacon = null,
  radarCenter = null,
  radarRadiusMeters = 380,
  fitBoundsPoints = null,
  fitPaddingTop = 76,
  fitPaddingBottom = 220,
  autoFollow = true,
  onUserPan,
  clusterMarkers = false,
  variant = 'light',
  ariaLabel = 'Interactive rescue map',
  height = '340px',
  interactiveHint,
  className = '',
}: LeafletMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const pickerLayerRef = useRef<L.LayerGroup | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const liveLayerRef = useRef<L.LayerGroup | null>(null);
  const onLocationSelectRef = useRef(onLocationSelect);
  const onMarkerClickRef = useRef(onMarkerClick);
  const onUserPanRef = useRef(onUserPan);
  const programmaticMoveRef = useRef(false);
  const hasCartoKey = Boolean(import.meta.env.VITE_CARTO_API_KEY?.trim());

  useEffect(() => {
    onLocationSelectRef.current = onLocationSelect;
  }, [onLocationSelect]);

  useEffect(() => {
    onMarkerClickRef.current = onMarkerClick;
  }, [onMarkerClick]);

  useEffect(() => {
    onUserPanRef.current = onUserPan;
  }, [onUserPan]);

  // Initialize Leaflet map once
  useEffect(() => {
    const container = containerRef.current;
    if (!container || mapRef.current) return;

    const map = L.map(container, {
      center: [center.lat, center.lng],
      zoom,
      zoomControl: false,
    });
    L.control.zoom({ position: 'bottomright' }).addTo(map);

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            try {
              map.invalidateSize({ animate: false });
            } catch {
              // ignore
            }
          })
        : null;
    resizeObserver?.observe(container);
    const invalidateTimer = setTimeout(() => {
      try {
        map.invalidateSize({ animate: false });
      } catch {
        // ignore
      }
    }, 180);

    const tiles = createTileLayer(variant);
    tiles.addTo(map);
    tileLayerRef.current = tiles;

    const markersLayer = L.layerGroup().addTo(map);
    const pickerLayer = L.layerGroup().addTo(map);
    const routeLayer = L.layerGroup().addTo(map);
    const liveLayer = L.layerGroup().addTo(map);

    map.on('click', (event: L.LeafletMouseEvent) => {
      if (onLocationSelectRef.current) {
        onLocationSelectRef.current(event.latlng.lat, event.latlng.lng);
      }
    });

    map.on('dragstart', () => {
      if (!programmaticMoveRef.current) {
        onUserPanRef.current?.();
      }
    });

    map.on('zoomstart', () => {
      if (!programmaticMoveRef.current) {
        onUserPanRef.current?.();
      }
    });

    mapRef.current = map;
    markersLayerRef.current = markersLayer;
    pickerLayerRef.current = pickerLayer;
    routeLayerRef.current = routeLayer;
    liveLayerRef.current = liveLayer;

    return () => {
      clearTimeout(invalidateTimer);
      resizeObserver?.disconnect();
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      markersLayerRef.current = null;
      pickerLayerRef.current = null;
      routeLayerRef.current = null;
      liveLayerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Swap CARTO Positron <-> Dark Matter cleanly when theme variant changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }
    const nextTiles = createTileLayer(variant);
    nextTiles.addTo(map);
    tileLayerRef.current = nextTiles;
  }, [variant]);

  // Center / zoom changes (skip when user manually panned off autoFollow)
  const centerLat = center.lat;
  const centerLng = center.lng;
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !autoFollow) return;
    if (fitBoundsPoints && fitBoundsPoints.length >= 2) return;
    if (!(Number.isFinite(centerLat) && Number.isFinite(centerLng))) return;
    programmaticMoveRef.current = true;
    map.setView([centerLat, centerLng], zoom, { animate: true });
    setTimeout(() => {
      programmaticMoveRef.current = false;
    }, 50);
  }, [autoFollow, centerLat, centerLng, fitBoundsPoints, zoom]);

  // Auto-fit bounds (volunteer + target) respecting bottom sheet padding
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !autoFollow || !fitBoundsPoints || fitBoundsPoints.length === 0) return;

    if (fitBoundsPoints.length === 1) {
      programmaticMoveRef.current = true;
      map.setView([fitBoundsPoints[0].lat, fitBoundsPoints[0].lng], Math.max(zoom, 15), {
        animate: true,
      });
      setTimeout(() => {
        programmaticMoveRef.current = false;
      }, 80);
      return;
    }

    const bounds = L.latLngBounds(fitBoundsPoints.map((p) => [p.lat, p.lng] as [number, number]));
    if (!bounds.isValid()) return;
    programmaticMoveRef.current = true;
    map.fitBounds(bounds, {
      paddingTopLeft: [40, fitPaddingTop],
      paddingBottomRight: [40, fitPaddingBottom],
      maxZoom: 16,
      animate: true,
    });
    setTimeout(() => {
      programmaticMoveRef.current = false;
    }, 120);
  }, [autoFollow, fitBoundsPoints, fitPaddingBottom, fitPaddingTop, zoom]);

  // Case markers + optional clustering + coarse area halos
  useEffect(() => {
    const map = mapRef.current;
    const layer = markersLayerRef.current;
    if (!map || !layer) return;

    const renderMarkers = () => {
      layer.clearLayers();
      const validMarkers = markers.filter((m) => isFiniteCoord(m));
      const shouldCluster = clusterMarkers && map.getZoom() < 15 && validMarkers.length > 3;
      const clusters = shouldCluster
        ? clusterByPixelGrid(map, validMarkers, 58)
        : validMarkers.map((m) => ({ lat: m.lat, lng: m.lng, markers: [m] }));

      for (const cluster of clusters) {
        if (cluster.markers.length > 1) {
          const hasCritical = cluster.markers.some(
            (m) => typeof m.severity === 'number' && m.severity >= 0.85,
          );
          const badgeBg = hasCritical ? '#DC2626' : '#0F0F0F';
          const badgeBorder = hasCritical ? '#FFD60A' : '#FFD60A';
          const clusterIcon = L.divIcon({
            className: 'paw-cluster-icon',
            html: `<div style="width:40px;height:40px;border-radius:9999px;background:${badgeBg};color:#FFFFFF;border:3px solid ${badgeBorder};box-shadow:0 6px 16px rgba(15,15,15,0.35);display:flex;align-items:center;justify-content:center;font-weight:800;font-size:13px;">${cluster.markers.length}</div>`,
            iconSize: [40, 40],
            iconAnchor: [20, 20],
          });

          const cm = L.marker([cluster.lat, cluster.lng], { icon: clusterIcon });
          cm.on('click', () => {
            programmaticMoveRef.current = true;
            map.setView([cluster.lat, cluster.lng], Math.min(map.getZoom() + 2, 16), {
              animate: true,
            });
            setTimeout(() => {
              programmaticMoveRef.current = false;
            }, 100);
          });
          cm.addTo(layer);
          continue;
        }

        const item = cluster.markers[0];
        const isActive = item.id === activeMarkerId;
        const color = getMarkerColor(item);

        if (item.isCoarse) {
          L.circle([item.lat, item.lng], {
            radius: item.coarseRadiusMeters ?? 380,
            color,
            weight: 1.5,
            opacity: 0.45,
            fillColor: color,
            fillOpacity: 0.12,
            interactive: false,
          }).addTo(layer);
        }

        const markerObj = L.marker([item.lat, item.lng], {
          icon: buildCaseMarkerIcon(item, isActive),
          zIndexOffset: isActive ? 500 : 100,
        });

        const safeTitle = escapeHtml(item.title);
        const safeSub = item.subtitle ? `<br/><span>${escapeHtml(item.subtitle)}</span>` : '';
        markerObj.bindPopup(`<strong>${safeTitle}</strong>${safeSub}`);
        markerObj.on('click', () => {
          onMarkerClickRef.current?.(item.id);
        });
        markerObj.addTo(layer);
      }
    };

    renderMarkers();
    if (clusterMarkers) {
      map.on('zoomend', renderMarkers);
      return () => {
        map.off('zoomend', renderMarkers);
      };
    }
  }, [activeMarkerId, clusterMarkers, markers]);

  // Location picker pin
  useEffect(() => {
    const layer = pickerLayerRef.current;
    if (!layer) return;
    layer.clearLayers();
    if (!selectedLocation) return;

    const pin = L.circleMarker([selectedLocation.lat, selectedLocation.lng], {
      radius: 9,
      color: '#0F0F0F',
      weight: 3,
      fillColor: '#FFD60A',
      fillOpacity: 1,
    });
    pin.bindPopup('Selected rescue location').addTo(layer);
  }, [selectedLocation]);

  // Uber-style dual casing route polyline (or dashed approx fallback)
  useEffect(() => {
    const layer = routeLayerRef.current;
    if (!layer) return;
    layer.clearLayers();
    const validRoute = routePoints.filter((pt) => isFiniteCoord(pt));
    if (validRoute.length < 2) return;

    const latlngs = validRoute.map((pt) => [pt.lat, pt.lng] as [number, number]);

    if (routeIsApprox) {
      L.polyline(latlngs, {
        color: '#0F0F0F',
        weight: 6,
        opacity: 0.55,
        dashArray: '10 10',
      }).addTo(layer);
      L.polyline(latlngs, {
        color: '#FFD60A',
        weight: 3,
        opacity: 0.95,
        dashArray: '10 10',
      }).addTo(layer);
    } else {
      L.polyline(latlngs, {
        color: '#0F0F0F',
        weight: 7,
        opacity: 0.9,
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(layer);
      L.polyline(latlngs, {
        color: '#FFD60A',
        weight: 3.5,
        opacity: 0.98,
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(layer);
    }
  }, [routeIsApprox, routePoints]);

  // User GPS dot, pre-accept coarse radar ring, and animated volunteer heading beacon
  useEffect(() => {
    const layer = liveLayerRef.current;
    if (!layer) return;
    try {
      layer.clearLayers();

      if (radarCenter) {
        L.circle([radarCenter.lat, radarCenter.lng], {
          radius: radarRadiusMeters,
          color: '#FFD60A',
          weight: 2,
          opacity: 0.65,
          fillColor: '#FFD60A',
          fillOpacity: 0.14,
          interactive: false,
        }).addTo(layer);

        const radarPulseIcon = L.divIcon({
          className: 'paw-radar-icon',
          html: `<div style="position:relative;width:64px;height:64px;display:flex;align-items:center;justify-content:center;pointer-events:none;">
          <span class="paw-pulse-ring" style="position:absolute;inset:4px;border-radius:9999px;border:2.5px solid #FFD60A;background:rgba(255,214,10,0.18);"></span>
        </div>`,
          iconSize: [64, 64],
          iconAnchor: [32, 32],
        });
        L.marker([radarCenter.lat, radarCenter.lng], {
          icon: radarPulseIcon,
          interactive: false,
        }).addTo(layer);
      }

      if (userLocation) {
        L.circleMarker([userLocation.lat, userLocation.lng], {
          radius: 16,
          color: '#2563EB',
          weight: 0,
          fillColor: '#2563EB',
          fillOpacity: 0.18,
        }).addTo(layer);

        L.circleMarker([userLocation.lat, userLocation.lng], {
          radius: 7,
          color: '#ffffff',
          weight: 2.5,
          fillColor: '#2563EB',
          fillOpacity: 1,
        })
          .bindPopup('Your location')
          .addTo(layer);
      }

      if (liveBeacon) {
        const marker = L.marker([liveBeacon.lat, liveBeacon.lng], {
          icon: buildVolunteerBeaconIcon(liveBeacon),
          zIndexOffset: 900,
        });
        if (liveBeacon.label) {
          marker.bindTooltip(escapeHtml(liveBeacon.label), {
            direction: 'top',
            offset: [0, -18],
          });
        }
        marker.addTo(layer);
      }
    } catch {
      // ignore Leaflet vector/SVG layer failures in headless jsdom
    }
  }, [liveBeacon, radarCenter, radarRadiusMeters, userLocation]);

  const useCssDarkFilter = variant === 'dark' && !hasCartoKey;

  return (
    <div
      className={`leaflet-map-wrapper ${useCssDarkFilter ? 'leaflet-dark-tiles' : ''} ${className}`}
    >
      <div
        ref={containerRef}
        className="leaflet-map-container"
        style={{
          height,
          backgroundColor: variant === 'dark' ? '#0F0F0F' : undefined,
        }}
        role="region"
        aria-label={ariaLabel}
        data-testid="leaflet-map"
      />
      {interactiveHint && (
        <p className="map-caption field-hint" role="note">
          {interactiveHint}
        </p>
      )}
    </div>
  );
}
