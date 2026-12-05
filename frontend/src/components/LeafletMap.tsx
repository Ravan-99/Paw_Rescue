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
  ariaLabel?: string;
  height?: string;
  interactiveHint?: string;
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
  ariaLabel = 'Interactive map',
  height = '360px',
  interactiveHint,
}: LeafletMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const pickerLayerRef = useRef<L.LayerGroup | null>(null);
  const onLocationSelectRef = useRef(onLocationSelect);

  useEffect(() => {
    onLocationSelectRef.current = onLocationSelect;
  }, [onLocationSelect]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let map: L.Map | null = null;
    try {
      map = L.map(container, {
        center: [center.lat, center.lng],
        zoom,
        zoomControl: true,
      });

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 19,
      }).addTo(map);

      markersLayerRef.current = L.layerGroup().addTo(map);
      pickerLayerRef.current = L.layerGroup().addTo(map);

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
    };
    // Initialize map once; center/zoom updates are handled in separate effects
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    try {
      map.setView([center.lat, center.lng], zoom);
    } catch {
      // ignore in jsdom
    }
  }, [center.lat, center.lng, zoom]);

  useEffect(() => {
    const layer = markersLayerRef.current;
    if (!layer) return;

    try {
      layer.clearLayers();
      for (const item of markers) {
        if (!Number.isFinite(item.lat) || !Number.isFinite(item.lng)) {
          continue;
        }
        const color = getMarkerColor(item);
        const circle = L.circleMarker([item.lat, item.lng], {
          radius: 9,
          color,
          fillColor: color,
          fillOpacity: 0.78,
          weight: 2,
        });

        const popupParts = [`<strong>${escapeHtml(item.title)}</strong>`];
        if (item.status) {
          popupParts.push(`<div>${escapeHtml(item.status)}</div>`);
        }
        if (item.subtitle) {
          popupParts.push(`<div>${escapeHtml(item.subtitle)}</div>`);
        }
        circle.bindPopup(popupParts.join(''));
        circle.addTo(layer);
      }
    } catch {
      // ignore in jsdom
    }
  }, [markers]);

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
    <div className="leaflet-map-wrapper">
      <div
        ref={containerRef}
        className="leaflet-map-container"
        style={{ height }}
        role="region"
        aria-label={ariaLabel}
        data-testid="leaflet-map"
      />
      {interactiveHint && <p className="field-hint">{interactiveHint}</p>}
    </div>
  );
}
