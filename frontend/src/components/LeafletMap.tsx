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
  userLocation?: GeoPoint | null;
  liveBeacon?: { lat: number; lng: number; label?: string } | null;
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

function getMarkerColor(marker: LeafletMapMarker): string {
  if (marker.color) return marker.color;
  switch (marker.status) {
    case 'Pending':
      return '#b91c1c';
    case 'Accepted':
      return '#b45309';
    case 'In Progress':
      return '#0f766e';
    case 'Rescued':
      return '#15803d';
    default:
      return '#b45309';
  }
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
  userLocation = null,
  liveBeacon = null,
  variant = 'light',
  ariaLabel = 'Interactive map',
  height = '360px',
  interactiveHint,
  className,
}: LeafletMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const pickerLayerRef = useRef<L.LayerGroup | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const liveLayerRef = useRef<L.LayerGroup | null>(null);
  const onLocationSelectRef = useRef(onLocationSelect);
  const onMarkerClickRef = useRef(onMarkerClick);

  useEffect(() => {
    onLocationSelectRef.current = onLocationSelect;
  }, [onLocationSelect]);

  useEffect(() => {
    onMarkerClickRef.current = onMarkerClick;
  }, [onMarkerClick]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let map: L.Map | null = null;
    try {
      map = L.map(container, {
        center: [center.lat, center.lng],
        zoom,
        zoomControl: variant !== 'dark',
      });

      const tileUrl = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
      const attribution = '&copy; OpenStreetMap contributors';

      L.tileLayer(tileUrl, {
        attribution,
        maxZoom: 19,
      }).addTo(map);

      const tilePane = map.getPane('tilePane');
      if (tilePane) {
        tilePane.style.filter =
          variant === 'dark'
            ? 'invert(100%) hue-rotate(180deg) brightness(86%) contrast(96%) grayscale(70%)'
            : '';
      }

      routeLayerRef.current = L.layerGroup().addTo(map);
      markersLayerRef.current = L.layerGroup().addTo(map);
      pickerLayerRef.current = L.layerGroup().addTo(map);
      liveLayerRef.current = L.layerGroup().addTo(map);

      map.on('click', (event: L.LeafletMouseEvent) => {
        if (onLocationSelectRef.current) {
          onLocationSelectRef.current(event.latlng.lat, event.latlng.lng);
        }
      });

      mapRef.current = map;
    } catch {
      // jsdom or headless environments without layout/canvas support
      mapRef.current = null;
    }

    return () => {
      if (map) {
        try {
          map.remove();
        } catch {
          // ignore cleanup errors in jsdom
        }
      }
      mapRef.current = null;
      markersLayerRef.current = null;
      pickerLayerRef.current = null;
      routeLayerRef.current = null;
      liveLayerRef.current = null;
    };
    // Initialize map once; center/zoom/variant updates are handled in separate effects
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const tilePane = map.getPane('tilePane');
    if (tilePane) {
      tilePane.style.filter =
        variant === 'dark'
          ? 'invert(100%) hue-rotate(180deg) brightness(86%) contrast(96%) grayscale(70%)'
          : '';
    }
  }, [variant]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    try {
      map.setView([center.lat, center.lng], zoom, { animate: true });
    } catch {
      // ignore in jsdom
    }
  }, [center.lat, center.lng, zoom]);

  useEffect(() => {
    const layer = liveLayerRef.current;
    if (!layer) return;

    try {
      layer.clearLayers();
      if (
        userLocation &&
        Number.isFinite(userLocation.lat) &&
        Number.isFinite(userLocation.lng)
      ) {
        // Uber-style live user blue halo + core dot
        L.circleMarker([userLocation.lat, userLocation.lng], {
          radius: 18,
          color: '#3B82F6',
          fillColor: '#3B82F6',
          fillOpacity: 0.18,
          weight: 1,
        }).addTo(layer);
        L.circleMarker([userLocation.lat, userLocation.lng], {
          radius: 7,
          color: '#FFFFFF',
          fillColor: '#2563EB',
          fillOpacity: 1,
          weight: 2.5,
        }).addTo(layer);
      }

      if (
        liveBeacon &&
        Number.isFinite(liveBeacon.lat) &&
        Number.isFinite(liveBeacon.lng)
      ) {
        L.circleMarker([liveBeacon.lat, liveBeacon.lng], {
          radius: 20,
          color: '#10B981',
          fillColor: '#10B981',
          fillOpacity: 0.2,
          weight: 1.5,
        }).addTo(layer);
        const beacon = L.circleMarker([liveBeacon.lat, liveBeacon.lng], {
          radius: 8,
          color: '#FFFFFF',
          fillColor: '#10B981',
          fillOpacity: 1,
          weight: 2.5,
        });
        if (liveBeacon.label) {
          beacon.bindPopup(`<strong>${escapeHtml(liveBeacon.label)}</strong>`);
        }
        beacon.addTo(layer);
      }
    } catch {
      // ignore in jsdom
    }
  }, [userLocation, liveBeacon]);

  useEffect(() => {
    const layer = markersLayerRef.current;
    if (!layer) return;

    try {
      layer.clearLayers();
      for (const item of markers) {
        if (!Number.isFinite(item.lat) || !Number.isFinite(item.lng)) {
          continue;
        }
        const isSelected = activeMarkerId === item.id;
        const color = isSelected ? '#FFD60A' : getMarkerColor(item);

        if (isSelected) {
          L.circleMarker([item.lat, item.lng], {
            radius: 28,
            color: '#FFD60A',
            fillColor: '#FFD60A',
            fillOpacity: 0.14,
            weight: 1,
          }).addTo(layer);
          L.circleMarker([item.lat, item.lng], {
            radius: 18,
            color: '#FFD60A',
            fillColor: '#FFD60A',
            fillOpacity: 0.28,
            weight: 1.5,
          }).addTo(layer);
        }

        const circle = L.circleMarker([item.lat, item.lng], {
          radius: isSelected ? 10 : 8,
          color: isSelected ? '#FFFFFF' : color,
          fillColor: color,
          fillOpacity: 0.92,
          weight: isSelected ? 3 : 2,
        });

        const popupParts = [`<strong>${escapeHtml(item.title)}</strong>`];
        if (item.status) {
          popupParts.push(`<div>${escapeHtml(item.status)}</div>`);
        }
        if (item.subtitle) {
          popupParts.push(`<div>${escapeHtml(item.subtitle)}</div>`);
        }
        circle.bindPopup(popupParts.join(''));
        circle.on('click', () => {
          onMarkerClickRef.current?.(item.id);
        });
        circle.addTo(layer);
      }
    } catch {
      // ignore in jsdom
    }
  }, [markers, activeMarkerId]);

  useEffect(() => {
    const layer = routeLayerRef.current;
    if (!layer) return;

    try {
      layer.clearLayers();
      const valid = routePoints.filter(
        (pt) => Number.isFinite(pt.lat) && Number.isFinite(pt.lng),
      );
      if (valid.length >= 2) {
        const latLngs = valid.map((pt) => [pt.lat, pt.lng] as [number, number]);
        // Outer glow
        L.polyline(latLngs, {
          color: '#FFD60A',
          weight: 12,
          opacity: 0.25,
          lineCap: 'round',
          lineJoin: 'round',
        }).addTo(layer);
        // Core yellow route line
        L.polyline(latLngs, {
          color: '#FFD60A',
          weight: 4.5,
          opacity: 0.95,
          lineCap: 'round',
          lineJoin: 'round',
        }).addTo(layer);
      }
    } catch {
      // ignore in jsdom
    }
  }, [routePoints]);

  useEffect(() => {
    const layer = pickerLayerRef.current;
    const map = mapRef.current;
    if (!layer) return;

    try {
      layer.clearLayers();
      if (
        selectedLocation &&
        Number.isFinite(selectedLocation.lat) &&
        Number.isFinite(selectedLocation.lng)
      ) {
        const pin = L.circleMarker([selectedLocation.lat, selectedLocation.lng], {
          radius: 10,
          color: '#0f766e',
          fillColor: '#14b8a6',
          fillOpacity: 0.9,
          weight: 3,
        });
        pin.addTo(layer);
        if (map) {
          map.panTo([selectedLocation.lat, selectedLocation.lng]);
        }
      }
    } catch {
      // ignore in jsdom
    }
  }, [selectedLocation]);

  return (
    <div
      className={
        className
          ? `leaflet-map-wrapper ${variant === 'dark' ? 'leaflet-dark-tiles' : ''} ${className}`
          : `leaflet-map-wrapper ${variant === 'dark' ? 'leaflet-dark-tiles' : ''}`
      }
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
      {interactiveHint && <p className="field-hint">{interactiveHint}</p>}
    </div>
  );
}
