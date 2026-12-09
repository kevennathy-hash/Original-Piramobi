import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import * as maplibregl from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { Box, Crosshair, Layers, Maximize2, Minimize2, ZoomIn } from 'lucide-react';
import type { GeoPointData, OnlineDriverPresence, RideStatus, VehicleCategory } from '../types';

if (typeof window !== 'undefined' && maplibreWorkerUrl) {
  maplibregl.setWorkerUrl(maplibreWorkerUrl);
}
import {
  computeMapViewportPlan,
  isPickupApproachPhase,
  type MapFocusPreference,
  type MapViewportPlan,
} from '../utils/mapFraming';
import {
  computeDeterministicStreetBearing,
  formatCompactMapLabel,
  resolveMapCameraPitch,
  resolveVehicleHeading,
  selectMapTileConfig,
  selectOpenFreeMapStyleOrSpec,
  shouldShowUserGpsDot,
  toLngLatCoordinates,
  type MapThemeMode,
  type MapVisualStyle,
} from '../utils/mapVisuals';
import { isDegenerateStraightLineGeometry } from '../utils/routeNavigation';

interface OpenStreetMapViewProps {
  center: { lat: number; lng: number };
  origin?: GeoPointData | null;
  destination?: GeoPointData | null;
  driverLocation?: { lat: number; lng: number } | null;
  assignedDriverId?: string | null;
  assignedVehicleType?: VehicleCategory;
  onlineDrivers?: OnlineDriverPresence[];
  rideStatus?: RideStatus | null;
  routeGeometry?: [number, number][] | null;
  approachRouteGeometry?: [number, number][] | null;
  routeSource?: 'road' | 'estimate';
  onRequestGps?: () => void;
  gpsSource?: 'gps' | 'default';
  prioritizePickupStop?: boolean;
  followDriverCenter?: boolean;
  isFullScreen?: boolean;
  onToggleFullScreen?: () => void;
  heightClass?: string;
  draggableOrigin?: boolean;
  draggableDestination?: boolean;
  onOriginDragEnd?: (coords: { lat: number; lng: number }) => void;
  onDestinationDragEnd?: (coords: { lat: number; lng: number }) => void;
  mapClickTarget?: 'origin' | 'destination' | null;
  onMapClickSelect?: (coords: { lat: number; lng: number }) => void;
}

function isPickupApproachPhaseLabel(
  rideStatus: RideStatus | null | undefined,
  prioritizePickupStop: boolean,
  hasApproachRoadRoute: boolean
): string {
  if (isPickupApproachPhase(rideStatus)) {
    if (!hasApproachRoadRoute) {
      return 'Centralizado · Traçando vias até o cliente';
    }
    return prioritizePickupStop
      ? 'Centralizado · 1ª parada cliente'
      : 'Centralizado · Indo ao embarque';
  }
  if (rideStatus === 'in_progress') {
    return 'Centralizado · Navegação nas vias';
  }
  return 'Centralizado · Zoom nas vias';
}

function escapeHtml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function isWebGLAvailable(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    return Boolean(
      canvas.getContext('webgl2') ||
        canvas.getContext('webgl') ||
        canvas.getContext('experimental-webgl')
    );
  } catch {
    return false;
  }
}

function readDocumentTheme(): MapThemeMode {
  if (typeof document === 'undefined') return 'dark';
  return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
}

function createTopDownCarSvg(bodyColor: string, accentColor: string): string {
  return `
    <svg width="26" height="26" viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <ellipse cx="16" cy="17" rx="8.5" ry="13.5" fill="rgba(2,6,23,0.32)"/>
      <rect x="8.5" y="3.5" width="15" height="25" rx="6" fill="${bodyColor}" stroke="#FFFFFF" stroke-width="1.8"/>
      <path d="M10.5 10.5C11 8.5 12.2 7.5 16 7.5C19.8 7.5 21 8.5 21.5 10.5L20.8 14.5H11.2L10.5 10.5Z" fill="#0F172A"/>
      <rect x="11.4" y="14.6" width="9.2" height="5.4" rx="1.6" fill="${accentColor}" fill-opacity="0.92"/>
      <path d="M11.6 21.2H20.4L19.8 24.4C19.5 25.1 18.6 25.5 16 25.5C13.4 25.5 12.5 25.1 12.2 24.4L11.6 21.2Z" fill="#0F172A"/>
      <rect x="9.6" y="4.5" width="3.2" height="1.5" rx="0.7" fill="#FEF08A"/>
      <rect x="19.2" y="4.5" width="3.2" height="1.5" rx="0.7" fill="#FEF08A"/>
      <rect x="6.8" y="11" width="1.8" height="3" rx="0.7" fill="${bodyColor}" stroke="#FFFFFF" stroke-width="0.8"/>
      <rect x="23.4" y="11" width="1.8" height="3" rx="0.7" fill="${bodyColor}" stroke="#FFFFFF" stroke-width="0.8"/>
    </svg>
  `;
}

function createTopDownMotoSvg(bodyColor: string): string {
  return `
    <svg width="24" height="24" viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <ellipse cx="16" cy="17" rx="5.5" ry="12" fill="rgba(2,6,23,0.32)"/>
      <rect x="14.2" y="3.5" width="3.6" height="6.2" rx="1.8" fill="#0F172A" stroke="#FFFFFF" stroke-width="1.2"/>
      <rect x="14.2" y="22.3" width="3.6" height="6.2" rx="1.8" fill="#0F172A" stroke="#FFFFFF" stroke-width="1.2"/>
      <path d="M10.2 9.5H21.8" stroke="#FFFFFF" stroke-width="2.4" stroke-linecap="round"/>
      <rect x="12" y="8.5" width="8" height="15" rx="4" fill="${bodyColor}" stroke="#FFFFFF" stroke-width="1.6"/>
      <circle cx="16" cy="15.5" r="3.2" fill="#0F172A" stroke="#FFFFFF" stroke-width="1.2"/>
      <rect x="14.5" y="4.4" width="3" height="1.4" rx="0.7" fill="#FEF08A"/>
    </svg>
  `;
}

function buildAssignedDriverHtml(vehicleType: VehicleCategory, headingDeg: number): string {
  const isMoto = vehicleType === 'moto';
  const vehicleSvg = isMoto
    ? createTopDownMotoSvg('#059669')
    : createTopDownCarSvg('#059669', '#34D399');
  return `
    <div style="position:relative;display:flex;align-items:center;justify-content:center;width:48px;height:48px;cursor:pointer;">
      <div class="piramobi-gps-pulse-ring" style="position:absolute;inset:4px;border-radius:9999px;background:rgba(16,185,129,0.28);border:1.5px solid rgba(16,185,129,0.55);"></div>
      <div style="position:relative;display:flex;align-items:center;justify-content:center;width:36px;height:36px;transform:rotate(${Math.round(headingDeg)}deg);transition:transform 320ms ease-out;filter:drop-shadow(0 4px 10px rgba(5,150,105,0.45));">
        ${vehicleSvg}
      </div>
    </div>
  `;
}

function buildOnlineStreetVehicleHtml(vehicleType: VehicleCategory, headingDeg: number): string {
  const isMoto = vehicleType === 'moto';
  const vehicleSvg = isMoto
    ? createTopDownMotoSvg('#D97706')
    : createTopDownCarSvg('#111827', '#E2E8F0');
  return `
    <div style="position:relative;display:flex;align-items:center;justify-content:center;width:34px;height:34px;cursor:pointer;">
      <div style="display:flex;align-items:center;justify-content:center;width:30px;height:30px;transform:rotate(${Math.round(headingDeg)}deg);filter:drop-shadow(0 3px 6px rgba(2,6,23,0.34));">
        ${vehicleSvg}
      </div>
    </div>
  `;
}

function buildOriginPinHtml(label: string): string {
  const safeLabel = escapeHtml(formatCompactMapLabel(label, 'Embarque'));
  return `
    <div style="position:relative;display:flex;flex-direction:column;align-items:center;cursor:pointer;">
      <div style="margin-bottom:5px;padding:3px 8px;border-radius:8px;background:#059669;color:#FFFFFF;border:1px solid rgba(255,255,255,0.28);box-shadow:0 6px 16px rgba(5,150,105,0.38);font-size:10px;font-weight:700;line-height:1.25;white-space:nowrap;max-width:168px;overflow:hidden;text-overflow:ellipsis;">
        <span style="color:#D1FAE5;margin-right:4px;">●</span>${safeLabel}
      </div>
      <div style="display:flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:9999px;background:#059669;border:2.5px solid #FFFFFF;box-shadow:0 4px 12px rgba(5,150,105,0.45);">
        <div style="width:7px;height:7px;border-radius:9999px;background:#FFFFFF;"></div>
      </div>
      <div style="width:2px;height:7px;background:#059669;border-radius:1px;"></div>
    </div>
  `;
}

function buildDestinationPinHtml(label: string): string {
  const safeLabel = escapeHtml(formatCompactMapLabel(label, 'Destino'));
  return `
    <div style="position:relative;display:flex;flex-direction:column;align-items:center;cursor:pointer;">
      <div style="margin-bottom:5px;padding:3px 8px;border-radius:8px;background:#2563EB;color:#FFFFFF;border:1px solid rgba(255,255,255,0.28);box-shadow:0 6px 16px rgba(37,99,235,0.38);font-size:10px;font-weight:700;line-height:1.25;white-space:nowrap;max-width:168px;overflow:hidden;text-overflow:ellipsis;">
        <span style="margin-right:4px;">■</span>${safeLabel}
      </div>
      <div style="display:flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:9999px;background:#2563EB;border:2.5px solid #FFFFFF;box-shadow:0 4px 12px rgba(37,99,235,0.45);">
        <div style="width:7px;height:7px;border-radius:2px;background:#FFFFFF;"></div>
      </div>
      <div style="width:0;height:0;border-left:5px solid transparent;border-right:5px solid transparent;border-top:7px solid #2563EB;margin-top:-1px;"></div>
    </div>
  `;
}

function buildUserBluePulseHtml(): string {
  return `
    <div style="position:relative;display:flex;align-items:center;justify-content:center;width:36px;height:36px;">
      <div class="piramobi-gps-pulse-ring" style="position:absolute;inset:2px;border-radius:9999px;background:rgba(37,99,235,0.26);border:1px solid rgba(37,99,235,0.45);"></div>
      <div style="position:relative;width:15px;height:15px;border-radius:9999px;background:#2563EB;border:3px solid #FFFFFF;box-shadow:0 2px 10px rgba(37,99,235,0.55);"></div>
    </div>
  `;
}

function createHtmlElement(html: string): HTMLDivElement {
  const el = document.createElement('div');
  el.innerHTML = html.trim();
  return el;
}

function buildBoundsFromLatLngPoints(
  points: [number, number][]
): [[number, number], [number, number]] {
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  for (const [lat, lng] of points) {
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
  }
  return [
    [minLng, minLat],
    [maxLng, maxLat],
  ];
}

function ensure3DBuildingsLayer(map: maplibregl.Map, theme: MapThemeMode) {
  if (!map.getSource('openmaptiles') || map.getLayer('piramobi-3d-buildings')) {
    return;
  }

  const styleLayers = map.getStyle()?.layers as
    | Array<{ id: string; type: string; layout?: Record<string, unknown> }>
    | undefined;
  const labelLayerId = styleLayers?.find(
    (layer) => layer.type === 'symbol' && layer.layout && 'text-field' in layer.layout
  )?.id;

  try {
    map.addLayer(
      {
        id: 'piramobi-3d-buildings',
        source: 'openmaptiles',
        'source-layer': 'building',
        type: 'fill-extrusion',
        minzoom: 14,
        paint: {
          'fill-extrusion-color': theme === 'dark' ? '#1E293B' : '#CBD5E1',
          'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 8],
          'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
          'fill-extrusion-opacity': theme === 'dark' ? 0.58 : 0.65,
        },
      },
      labelLayerId
    );
  } catch {
    // Style without compatible building source layer
  }
}

export function OpenStreetMapView({
  center,
  origin,
  destination,
  driverLocation,
  assignedDriverId = null,
  assignedVehicleType = 'car',
  onlineDrivers = [],
  rideStatus = null,
  routeGeometry,
  approachRouteGeometry,
  routeSource = 'estimate',
  onRequestGps,
  gpsSource = 'default',
  prioritizePickupStop = false,
  followDriverCenter = false,
  isFullScreen = false,
  onToggleFullScreen,
  heightClass = 'h-[320px] lg:h-[520px]',
  draggableOrigin = false,
  draggableDestination = false,
  onOriginDragEnd,
  onDestinationDragEnd,
  mapClickTarget = null,
  onMapClickSelect,
}: OpenStreetMapViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const maplibreRef = useRef<maplibregl.Map | null>(null);
  const maplibreMarkersRef = useRef<maplibregl.Marker[]>([]);
  const leafletMapRef = useRef<L.Map | null>(null);
  const leafletBaseLayerRef = useRef<L.TileLayer | null>(null);
  const leafletRoadsLayerRef = useRef<L.TileLayer | null>(null);
  const leafletLabelsLayerRef = useRef<L.TileLayer | null>(null);
  const leafletGroupRef = useRef<L.LayerGroup | null>(null);
  const previousDriverLocationRef = useRef<{ lat: number; lng: number } | null>(null);
  const appliedStyleKeyRef = useRef<string>('');
  const lastCameraSigRef = useRef<string>('');
  const autoRecenterTimerRef = useRef<number | null>(null);
  const onOriginDragEndRef = useRef(onOriginDragEnd);
  onOriginDragEndRef.current = onOriginDragEnd;
  const onDestinationDragEndRef = useRef(onDestinationDragEnd);
  onDestinationDragEndRef.current = onDestinationDragEnd;
  const mapClickTargetRef = useRef(mapClickTarget);
  mapClickTargetRef.current = mapClickTarget;
  const onMapClickSelectRef = useRef(onMapClickSelect);
  onMapClickSelectRef.current = onMapClickSelect;

  const [focusPreference, setFocusPreference] = useState<MapFocusPreference>('auto');
  const [isTemporarilyDetached, setIsTemporarilyDetached] = useState<boolean>(false);
  const [recenterTick, setRecenterTick] = useState<number>(0);
  const [currentZoom, setCurrentZoom] = useState<number>(() =>
    followDriverCenter ? (isFullScreen ? 17.5 : 17) : 15
  );
  const [mapStyle, setMapStyle] = useState<MapVisualStyle>('uber');
  const [is3DEnabled, setIs3DEnabled] = useState<boolean>(true);
  const [themeMode, setThemeMode] = useState<MapThemeMode>(readDocumentTheme);
  const [useLeafletFallback, setUseLeafletFallback] = useState<boolean>(
    () => !isWebGLAvailable()
  );

  const triggerManualRecenter = useCallback(() => {
    if (autoRecenterTimerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(autoRecenterTimerRef.current);
      autoRecenterTimerRef.current = null;
    }
    setFocusPreference('auto');
    setIsTemporarilyDetached(false);
    setRecenterTick((t) => t + 1);
    onRequestGps?.();
  }, [onRequestGps]);

  useEffect(() => {
    return () => {
      if (autoRecenterTimerRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(autoRecenterTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    setThemeMode(readDocumentTheme());
    const observer = new MutationObserver(() => {
      setThemeMode(readDocumentTheme());
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    setFocusPreference((prev) => (prev === 'auto' ? prev : 'auto'));
    setIsTemporarilyDetached((prev) => (prev ? false : prev));
  }, [rideStatus, followDriverCenter, isFullScreen]);

  // Whenever real driver location updates while followDriverCenter is enabled, re-lock centering
  useEffect(() => {
    if (!followDriverCenter) return;
    setIsTemporarilyDetached((prev) => (prev ? false : prev));
  }, [followDriverCenter, driverLocation?.lat, driverLocation?.lng, center.lat, center.lng]);

  const onlineDriversSig = useMemo(
    () =>
      onlineDrivers
        .filter((d) => d.online && d.gpsActive)
        .map(
          (d) =>
            `${d.uid}:${d.lat.toFixed(5)},${d.lng.toFixed(5)}:${d.vehicleType || ''}:${d.vehicleLabel || ''}`
        )
        .join('|'),
    [onlineDrivers]
  );

  const originLat = origin?.lat;
  const originLng = origin?.lng;
  const originAddress = origin?.address;
  const destLat = destination?.lat;
  const destLng = destination?.lng;
  const destAddress = destination?.address;
  const driverLocLat = driverLocation?.lat;
  const driverLocLng = driverLocation?.lng;

  const safeRouteGeometry = useMemo(
    () =>
      Array.isArray(routeGeometry) && !isDegenerateStraightLineGeometry(routeGeometry)
        ? routeGeometry
        : null,
    [routeGeometry]
  );

  const safeApproachRouteGeometry = useMemo(
    () =>
      Array.isArray(approachRouteGeometry) &&
      !isDegenerateStraightLineGeometry(approachRouteGeometry)
        ? approachRouteGeometry
        : null,
    [approachRouteGeometry]
  );

  const viewportPlan: MapViewportPlan = useMemo(
    () =>
      computeMapViewportPlan({
        center,
        origin,
        destination,
        driverLocation,
        rideStatus,
        routeGeometry: safeRouteGeometry,
        approachRouteGeometry: safeApproachRouteGeometry,
        focusPreference,
        prioritizePickupStop,
        followDriverCenter,
        isFullScreen,
      }),
    [
      center.lat,
      center.lng,
      origin?.lat,
      origin?.lng,
      destination?.lat,
      destination?.lng,
      driverLocation?.lat,
      driverLocation?.lng,
      rideStatus,
      safeRouteGeometry,
      safeApproachRouteGeometry,
      focusPreference,
      prioritizePickupStop,
      followDriverCenter,
      isFullScreen,
    ]
  );

  const showUserGpsDot = useMemo(
    () =>
      shouldShowUserGpsDot({
        gpsSource,
        center,
        driverLocation,
      }),
    [gpsSource, center.lat, center.lng, driverLocation?.lat, driverLocation?.lng]
  );

  const syncVectorRoutesAndMarkers = useCallback(
    (map: maplibregl.Map) => {
      const isDarkTiles = themeMode === 'dark' && mapStyle === 'uber';
      const routeCasingColor = isDarkTiles ? '#020617' : '#FFFFFF';
      const isApproachView =
        isPickupApproachPhase(rideStatus) || viewportPlan.mode === 'same_city_pickup';

      if (mapStyle === 'uber') {
        ensure3DBuildingsLayer(map, themeMode);
      }

      const tripCoords: [number, number][] =
        safeRouteGeometry && safeRouteGeometry.length >= 2
          ? toLngLatCoordinates(safeRouteGeometry)
          : [];

      const approachCoords: [number, number][] =
        safeApproachRouteGeometry && safeApproachRouteGeometry.length >= 2
          ? toLngLatCoordinates(safeApproachRouteGeometry)
          : [];

      const tripGeoJson: GeoJSON.FeatureCollection = {
        type: 'FeatureCollection',
        features:
          tripCoords.length >= 2
            ? [
                {
                  type: 'Feature',
                  properties: {},
                  geometry: { type: 'LineString', coordinates: tripCoords },
                },
              ]
            : [],
      };

      const approachGeoJson: GeoJSON.FeatureCollection = {
        type: 'FeatureCollection',
        features:
          approachCoords.length >= 2
            ? [
                {
                  type: 'Feature',
                  properties: {},
                  geometry: { type: 'LineString', coordinates: approachCoords },
                },
              ]
            : [],
      };

      const existingTripSource = map.getSource('piramobi-trip-route') as
        | maplibregl.GeoJSONSource
        | undefined;
      if (existingTripSource) {
        existingTripSource.setData(tripGeoJson);
      } else {
        map.addSource('piramobi-trip-route', { type: 'geojson', data: tripGeoJson });
        map.addLayer({
          id: 'piramobi-trip-glow',
          type: 'line',
          source: 'piramobi-trip-route',
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: {
            'line-color': '#2563EB',
            'line-width': 13,
            'line-opacity': isApproachView ? 0.12 : 0.22,
          },
        });
        map.addLayer({
          id: 'piramobi-trip-casing',
          type: 'line',
          source: 'piramobi-trip-route',
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: {
            'line-color': routeCasingColor,
            'line-width': 8.5,
            'line-opacity': isApproachView ? 0.5 : 0.92,
          },
        });
        map.addLayer({
          id: 'piramobi-trip-core',
          type: 'line',
          source: 'piramobi-trip-route',
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: {
            'line-color': isDarkTiles || mapStyle === 'satellite' ? '#3B82F6' : '#1D4ED8',
            'line-width': 5,
            'line-opacity': isApproachView ? 0.58 : 0.98,
          },
        });
        map.addLayer({
          id: 'piramobi-trip-dash',
          type: 'line',
          source: 'piramobi-trip-route',
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: {
            'line-color': '#BFDBFE',
            'line-width': 2.2,
            'line-dasharray': [2, 3],
            'line-opacity': isApproachView ? 0.35 : 0.72,
          },
        });
      }

      if (map.getLayer('piramobi-trip-casing')) {
        map.setPaintProperty('piramobi-trip-casing', 'line-color', routeCasingColor);
        map.setPaintProperty(
          'piramobi-trip-core',
          'line-color',
          isDarkTiles || mapStyle === 'satellite' ? '#3B82F6' : '#1D4ED8'
        );
      }

      const existingApproachSource = map.getSource('piramobi-approach-route') as
        | maplibregl.GeoJSONSource
        | undefined;
      if (existingApproachSource) {
        existingApproachSource.setData(approachGeoJson);
      } else {
        map.addSource('piramobi-approach-route', { type: 'geojson', data: approachGeoJson });
        map.addLayer({
          id: 'piramobi-approach-glow',
          type: 'line',
          source: 'piramobi-approach-route',
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: {
            'line-color': '#10B981',
            'line-width': 12,
            'line-opacity': 0.24,
          },
        });
        map.addLayer({
          id: 'piramobi-approach-casing',
          type: 'line',
          source: 'piramobi-approach-route',
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: {
            'line-color': routeCasingColor,
            'line-width': 8,
            'line-opacity': 0.94,
          },
        });
        map.addLayer({
          id: 'piramobi-approach-core',
          type: 'line',
          source: 'piramobi-approach-route',
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: {
            'line-color': '#059669',
            'line-width': 4.8,
            'line-opacity': 0.98,
          },
        });
      }

      if (map.getLayer('piramobi-approach-casing')) {
        map.setPaintProperty('piramobi-approach-casing', 'line-color', routeCasingColor);
      }
    },
    [safeRouteGeometry, safeApproachRouteGeometry, rideStatus, viewportPlan.mode, themeMode, mapStyle]
  );

  const syncVectorRoutesRef = useRef(syncVectorRoutesAndMarkers);
  syncVectorRoutesRef.current = syncVectorRoutesAndMarkers;

  // ------------------------------------------------------------------
  // PRIMARY RENDERER: MapLibre GL JS + Free OpenFreeMap / Esri Satellite
  // ------------------------------------------------------------------
  useEffect(() => {
    if (useLeafletFallback || !containerRef.current || maplibreRef.current) return;

    try {
      const initialStyleKey = `${mapStyle}:${themeMode}`;
      appliedStyleKeyRef.current = initialStyleKey;

      const initialCenter: [number, number] =
        viewportPlan.center && viewportPlan.center.length === 2
          ? [viewportPlan.center[1], viewportPlan.center[0]]
          : [center.lng, center.lat];
      const initialZoom = viewportPlan.zoom ?? (followDriverCenter ? 17 : 15);

      const map = new maplibregl.Map({
        container: containerRef.current,
        style: selectOpenFreeMapStyleOrSpec({
          style: mapStyle,
          theme: themeMode,
        }) as maplibregl.MapOptions['style'],
        center: initialCenter,
        zoom: initialZoom,
        pitch: resolveMapCameraPitch({ is3DEnabled, zoomMode: viewportPlan.mode }),
        bearing: 0,
        attributionControl: false,
        canvasContextAttributes: {
          antialias: true,
          preserveDrawingBuffer: true,
        },
      });

      map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
      map.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'bottom-right');

      map.on('zoomend', () => {
        const nextZoom = Number(map.getZoom().toFixed(1));
        setCurrentZoom((prev) => (prev === nextZoom ? prev : nextZoom));
      });

      map.on('dragstart', () => {
        if (!followDriverCenter) return;
        setIsTemporarilyDetached(true);
        if (autoRecenterTimerRef.current !== null && typeof window !== 'undefined') {
          window.clearTimeout(autoRecenterTimerRef.current);
        }
        if (typeof window !== 'undefined') {
          autoRecenterTimerRef.current = window.setTimeout(() => {
            setIsTemporarilyDetached(false);
            setFocusPreference('auto');
            setRecenterTick((t) => t + 1);
          }, 3500);
        }
      });

      map.on('click', (evt: maplibregl.MapMouseEvent) => {
        if (!mapClickTargetRef.current || !onMapClickSelectRef.current) return;
        onMapClickSelectRef.current({ lat: evt.lngLat.lat, lng: evt.lngLat.lng });
      });

      map.on('error', (evt: maplibregl.Event & { error?: Error }) => {
        const msg = evt?.error?.message?.toLowerCase() || '';
        if (msg.includes('webgl')) {
          setUseLeafletFallback(true);
        }
      });

      map.on('style.load', () => {
        syncVectorRoutesRef.current(map);
      });
      map.on('styledata', () => {
        if (map.getStyle()?.layers?.length && !map.getSource('piramobi-trip-route')) {
          syncVectorRoutesRef.current(map);
        }
      });

      maplibreRef.current = map;

      let resizeObserver: ResizeObserver | null = null;
      if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
        resizeObserver = new ResizeObserver(() => {
          map.resize();
        });
        resizeObserver.observe(containerRef.current);
      }

      return () => {
        resizeObserver?.disconnect();
        maplibreMarkersRef.current.forEach((m) => m.remove());
        maplibreMarkersRef.current = [];
        map.remove();
        maplibreRef.current = null;
      };
    } catch {
      setUseLeafletFallback(true);
      return undefined;
    }
  }, [useLeafletFallback]);

  // Update Vector/Satellite style when Claro/Escuro or Mapa/Satélite changes
  useEffect(() => {
    if (useLeafletFallback) return;
    const map = maplibreRef.current;
    if (!map) return;

    const nextKey = `${mapStyle}:${themeMode}`;
    if (appliedStyleKeyRef.current === nextKey) return;
    appliedStyleKeyRef.current = nextKey;

    const styleOrSpec = selectOpenFreeMapStyleOrSpec({
      style: mapStyle,
      theme: themeMode,
    });
    map.once('style.load', () => {
      syncVectorRoutesRef.current(map);
    });
    map.setStyle(styleOrSpec as NonNullable<maplibregl.MapOptions['style']>);
  }, [useLeafletFallback, mapStyle, themeMode]);

  // Sync routes, markers, and camera viewport on MapLibre
  useEffect(() => {
    if (useLeafletFallback) return;
    const map = maplibreRef.current;
    if (!map) return;

    if (map.getStyle()?.layers?.length) {
      syncVectorRoutesAndMarkers(map);
    }

    maplibreMarkersRef.current.forEach((m) => m.remove());
    maplibreMarkersRef.current = [];

    const isApproachView =
      isPickupApproachPhase(rideStatus) || viewportPlan.mode === 'same_city_pickup';
    const hasRoadPolyline = Boolean(safeRouteGeometry && safeRouteGeometry.length >= 2);
    const hasApproachPolyline = Boolean(
      safeApproachRouteGeometry && safeApproachRouteGeometry.length >= 2
    );

    map.getCanvas().style.cursor = mapClickTarget ? 'crosshair' : '';

    if (origin) {
      const el = createHtmlElement(buildOriginPinHtml(origin.address));
      const marker = new maplibregl.Marker({
        element: el,
        anchor: 'bottom',
        draggable: Boolean(draggableOrigin),
      })
        .setLngLat([origin.lng, origin.lat])
        .setPopup(
          new maplibregl.Popup({ offset: 22 }).setHTML(
            `<strong>Ponto de embarque</strong><br/>${escapeHtml(origin.address)}`
          )
        )
        .addTo(map);
      if (draggableOrigin) {
        marker.on('dragend', () => {
          const ll = marker.getLngLat();
          onOriginDragEndRef.current?.({ lat: ll.lat, lng: ll.lng });
        });
      }
      maplibreMarkersRef.current.push(marker);
    }

    if (destination) {
      const el = createHtmlElement(buildDestinationPinHtml(destination.address));
      const marker = new maplibregl.Marker({
        element: el,
        anchor: 'bottom',
        draggable: Boolean(draggableDestination),
      })
        .setLngLat([destination.lng, destination.lat])
        .setPopup(
          new maplibregl.Popup({ offset: 22 }).setHTML(
            `<strong>Destino</strong><br/>${escapeHtml(destination.address)}`
          )
        )
        .addTo(map);
      if (draggableDestination) {
        marker.on('dragend', () => {
          const ll = marker.getLngLat();
          onDestinationDragEndRef.current?.({ lat: ll.lat, lng: ll.lng });
        });
      }
      maplibreMarkersRef.current.push(marker);
    }

    const activeStreetDrivers = onlineDrivers.filter(
      (d) => d.online && d.gpsActive && (!assignedDriverId || d.uid !== assignedDriverId)
    );
    activeStreetDrivers.forEach((d) => {
      const isMoto = d.vehicleType === 'moto';
      const heading = computeDeterministicStreetBearing(d.uid);
      const el = createHtmlElement(
        buildOnlineStreetVehicleHtml(isMoto ? 'moto' : 'car', heading)
      );
      const marker = new maplibregl.Marker({ element: el, anchor: 'center' })
        .setLngLat([d.lng, d.lat])
        .setPopup(
          new maplibregl.Popup({ offset: 16 }).setHTML(
            `<strong>${isMoto ? 'Mototáxi online' : 'Motorista online'}</strong><br/>${escapeHtml(
              d.vehicleLabel || 'Disponível em Pirapemas - MA'
            )}`
          )
        )
        .addTo(map);
      maplibreMarkersRef.current.push(marker);
    });

    if (driverLocation) {
      const isAssignedMoto = assignedVehicleType === 'moto';
      const activePath =
        hasApproachPolyline && isApproachView
          ? safeApproachRouteGeometry
          : hasRoadPolyline
            ? safeRouteGeometry
            : safeApproachRouteGeometry;
      const heading = resolveVehicleHeading({
        current: driverLocation,
        previous: previousDriverLocationRef.current,
        target: isApproachView ? origin : destination || origin,
        routePoints: activePath,
      });
      previousDriverLocationRef.current = driverLocation;

      const el = createHtmlElement(
        buildAssignedDriverHtml(isAssignedMoto ? 'moto' : 'car', heading)
      );
      const marker = new maplibregl.Marker({ element: el, anchor: 'center' })
        .setLngLat([driverLocation.lng, driverLocation.lat])
        .setPopup(
          new maplibregl.Popup({ offset: 18 }).setHTML(
            `<strong>${isAssignedMoto ? 'Mototáxi PiraMobi' : 'Motorista PiraMobi'}</strong>`
          )
        )
        .addTo(map);
      maplibreMarkersRef.current.push(marker);
    } else {
      previousDriverLocationRef.current = null;
    }

    if (showUserGpsDot) {
      const el = createHtmlElement(buildUserBluePulseHtml());
      const marker = new maplibregl.Marker({ element: el, anchor: 'center' })
        .setLngLat([center.lng, center.lat])
        .addTo(map);
      maplibreMarkersRef.current.push(marker);
    }

    const targetPitch = resolveMapCameraPitch({
      is3DEnabled,
      zoomMode: viewportPlan.mode,
    });

    const cameraSig =
      viewportPlan.action === 'setView' && viewportPlan.center
        ? `setView|${viewportPlan.mode}|${viewportPlan.center[0].toFixed(5)}|${viewportPlan.center[1].toFixed(5)}|${viewportPlan.zoom ?? 15.5}|${targetPitch}|${recenterTick}`
        : `fitBounds|${viewportPlan.mode}|${(viewportPlan.boundsPoints || []).map(([la, ln]) => `${la.toFixed(4)},${ln.toFixed(4)}`).join(';')}|${viewportPlan.maxZoom}|${targetPitch}|${recenterTick}`;

    if (!isTemporarilyDetached && lastCameraSigRef.current !== cameraSig) {
      lastCameraSigRef.current = cameraSig;
      if (viewportPlan.action === 'setView' && viewportPlan.center) {
        map.easeTo({
          center: [viewportPlan.center[1], viewportPlan.center[0]],
          zoom: viewportPlan.zoom ?? 15.5,
          pitch: targetPitch,
          duration: 420,
        });
      } else if (
        viewportPlan.action === 'fitBounds' &&
        viewportPlan.boundsPoints &&
        viewportPlan.boundsPoints.length >= 2
      ) {
        map.fitBounds(buildBoundsFromLatLngPoints(viewportPlan.boundsPoints), {
          padding: {
            top: 108,
            bottom: 84,
            left: 52,
            right: 58,
          },
          maxZoom: viewportPlan.maxZoom,
          pitch: targetPitch,
          duration: 520,
        });
      }
      const nextZoom = Number((viewportPlan.zoom ?? map.getZoom()).toFixed(1));
      setCurrentZoom((prev) => (prev === nextZoom ? prev : nextZoom));
    }
  }, [
    useLeafletFallback,
    center.lat,
    center.lng,
    originLat,
    originLng,
    originAddress,
    destLat,
    destLng,
    destAddress,
    driverLocLat,
    driverLocLng,
    assignedDriverId,
    assignedVehicleType,
    onlineDriversSig,
    rideStatus,
    safeRouteGeometry,
    safeApproachRouteGeometry,
    viewportPlan,
    showUserGpsDot,
    is3DEnabled,
    isTemporarilyDetached,
    recenterTick,
    syncVectorRoutesAndMarkers,
    draggableOrigin,
    draggableDestination,
    mapClickTarget,
  ]);

  // ------------------------------------------------------------------
  // FALLBACK RENDERER: Leaflet + Watermark-Free Esri Tiles (if no WebGL)
  // ------------------------------------------------------------------
  useEffect(() => {
    if (!useLeafletFallback || !containerRef.current || leafletMapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [
        viewportPlan.center?.[0] ?? center.lat,
        viewportPlan.center?.[1] ?? center.lng,
      ],
      zoom: viewportPlan.zoom ?? (followDriverCenter ? 17 : 15),
      zoomControl: true,
      attributionControl: true,
    });

    map.on('zoomend', () => {
      const nextZoom = Number(map.getZoom().toFixed(1));
      setCurrentZoom((prev) => (prev === nextZoom ? prev : nextZoom));
    });

    map.on('dragstart', () => {
      if (!followDriverCenter) return;
      setIsTemporarilyDetached(true);
      if (autoRecenterTimerRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(autoRecenterTimerRef.current);
      }
      if (typeof window !== 'undefined') {
        autoRecenterTimerRef.current = window.setTimeout(() => {
          setIsTemporarilyDetached(false);
          setFocusPreference('auto');
          setRecenterTick((t) => t + 1);
        }, 3500);
      }
    });

    map.on('click', (evt: L.LeafletMouseEvent) => {
      if (!mapClickTargetRef.current || !onMapClickSelectRef.current) return;
      onMapClickSelectRef.current({ lat: evt.latlng.lat, lng: evt.latlng.lng });
    });

    const group = L.layerGroup().addTo(map);
    leafletMapRef.current = map;
    leafletGroupRef.current = group;

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
      resizeObserver = new ResizeObserver(() => {
        map.invalidateSize();
      });
      resizeObserver.observe(containerRef.current);
    }

    return () => {
      resizeObserver?.disconnect();
      map.remove();
      leafletMapRef.current = null;
      leafletBaseLayerRef.current = null;
      leafletRoadsLayerRef.current = null;
      leafletLabelsLayerRef.current = null;
      leafletGroupRef.current = null;
    };
  }, [useLeafletFallback]);

  useEffect(() => {
    if (!useLeafletFallback) return;
    const map = leafletMapRef.current;
    if (!map) return;

    if (leafletBaseLayerRef.current) {
      map.removeLayer(leafletBaseLayerRef.current);
      leafletBaseLayerRef.current = null;
    }
    if (leafletRoadsLayerRef.current) {
      map.removeLayer(leafletRoadsLayerRef.current);
      leafletRoadsLayerRef.current = null;
    }
    if (leafletLabelsLayerRef.current) {
      map.removeLayer(leafletLabelsLayerRef.current);
      leafletLabelsLayerRef.current = null;
    }

    const config = selectMapTileConfig({ style: mapStyle, theme: themeMode });
    const base = L.tileLayer(config.baseUrl, {
      attribution: config.attribution,
      maxNativeZoom: config.maxZoom,
      maxZoom: 19,
    }).addTo(map);
    base.bringToBack();
    leafletBaseLayerRef.current = base;

    if (config.roadsOverlayUrl) {
      leafletRoadsLayerRef.current = L.tileLayer(config.roadsOverlayUrl, {
        maxNativeZoom: config.maxZoom,
        maxZoom: 19,
        pane: 'overlayPane',
      }).addTo(map);
    }
    if (config.labelsOverlayUrl) {
      leafletLabelsLayerRef.current = L.tileLayer(config.labelsOverlayUrl, {
        maxNativeZoom: config.maxZoom,
        maxZoom: 19,
        pane: 'overlayPane',
      }).addTo(map);
    }
  }, [useLeafletFallback, mapStyle, themeMode]);

  useEffect(() => {
    if (!useLeafletFallback) return;
    const map = leafletMapRef.current;
    const group = leafletGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    const isDarkTiles = themeMode === 'dark' && mapStyle === 'uber';
    const routeCasingColor = isDarkTiles ? '#020617' : '#FFFFFF';
    const isApproachView =
      isPickupApproachPhase(rideStatus) || viewportPlan.mode === 'same_city_pickup';

    const hasRoadPolyline = Boolean(safeRouteGeometry && safeRouteGeometry.length >= 2);
    if (hasRoadPolyline && safeRouteGeometry) {
      L.polyline(safeRouteGeometry, {
        color: routeCasingColor,
        weight: 8.5,
        opacity: isApproachView ? 0.45 : 0.9,
        lineJoin: 'round',
        lineCap: 'round',
      }).addTo(group);
      L.polyline(safeRouteGeometry, {
        color: isDarkTiles || mapStyle === 'satellite' ? '#3B82F6' : '#1D4ED8',
        weight: 5,
        opacity: isApproachView ? 0.55 : 0.98,
        lineJoin: 'round',
        lineCap: 'round',
      }).addTo(group);
    }

    const hasApproachPolyline = Boolean(
      safeApproachRouteGeometry && safeApproachRouteGeometry.length >= 2
    );
    if (hasApproachPolyline && safeApproachRouteGeometry) {
      L.polyline(safeApproachRouteGeometry, {
        color: routeCasingColor,
        weight: 8,
        opacity: 0.92,
        lineJoin: 'round',
        lineCap: 'round',
      }).addTo(group);
      L.polyline(safeApproachRouteGeometry, {
        color: '#059669',
        weight: 4.5,
        opacity: 0.98,
        lineJoin: 'round',
        lineCap: 'round',
      }).addTo(group);
    }

    if (containerRef.current) {
      containerRef.current.style.cursor = mapClickTarget ? 'crosshair' : '';
    }

    if (origin) {
      const originMarker = L.marker([origin.lat, origin.lng], {
        draggable: Boolean(draggableOrigin),
        icon: L.divIcon({
          className: 'piramobi-map-pin-passenger',
          html: buildOriginPinHtml(origin.address),
          iconSize: [180, 58],
          iconAnchor: [90, 56],
        }),
      })
        .bindPopup(`<strong>Ponto de embarque</strong><br/>${escapeHtml(origin.address)}`)
        .addTo(group);
      if (draggableOrigin) {
        originMarker.on('dragend', () => {
          const ll = originMarker.getLatLng();
          onOriginDragEndRef.current?.({ lat: ll.lat, lng: ll.lng });
        });
      }
    }

    if (destination) {
      const destMarker = L.marker([destination.lat, destination.lng], {
        draggable: Boolean(draggableDestination),
        icon: L.divIcon({
          className: 'piramobi-map-pin-destination',
          html: buildDestinationPinHtml(destination.address),
          iconSize: [180, 60],
          iconAnchor: [90, 58],
        }),
      })
        .bindPopup(`<strong>Destino</strong><br/>${escapeHtml(destination.address)}`)
        .addTo(group);
      if (draggableDestination) {
        destMarker.on('dragend', () => {
          const ll = destMarker.getLatLng();
          onDestinationDragEndRef.current?.({ lat: ll.lat, lng: ll.lng });
        });
      }
    }

    const activeStreetDrivers = onlineDrivers.filter(
      (d) => d.online && d.gpsActive && (!assignedDriverId || d.uid !== assignedDriverId)
    );
    activeStreetDrivers.forEach((d) => {
      const isMoto = d.vehicleType === 'moto';
      const heading = computeDeterministicStreetBearing(d.uid);
      L.marker([d.lat, d.lng], {
        icon: L.divIcon({
          className: 'piramobi-map-pin-online-driver',
          html: buildOnlineStreetVehicleHtml(isMoto ? 'moto' : 'car', heading),
          iconSize: [34, 34],
          iconAnchor: [17, 17],
        }),
      }).addTo(group);
    });

    if (driverLocation) {
      const isAssignedMoto = assignedVehicleType === 'moto';
      const heading = resolveVehicleHeading({
        current: driverLocation,
        previous: previousDriverLocationRef.current,
        target: isApproachView ? origin : destination || origin,
        routePoints: hasApproachPolyline ? safeApproachRouteGeometry : safeRouteGeometry,
      });
      previousDriverLocationRef.current = driverLocation;
      L.marker([driverLocation.lat, driverLocation.lng], {
        icon: L.divIcon({
          className: 'piramobi-map-pin-driver',
          html: buildAssignedDriverHtml(isAssignedMoto ? 'moto' : 'car', heading),
          iconSize: [48, 48],
          iconAnchor: [24, 24],
        }),
      }).addTo(group);
    } else {
      previousDriverLocationRef.current = null;
    }

    if (showUserGpsDot) {
      L.marker([center.lat, center.lng], {
        icon: L.divIcon({
          className: 'piramobi-map-user-gps',
          html: buildUserBluePulseHtml(),
          iconSize: [36, 36],
          iconAnchor: [18, 18],
        }),
      }).addTo(group);
    }

    const cameraSig =
      viewportPlan.action === 'setView' && viewportPlan.center
        ? `setView|${viewportPlan.mode}|${viewportPlan.center[0].toFixed(5)}|${viewportPlan.center[1].toFixed(5)}|${viewportPlan.zoom ?? 16}|${recenterTick}`
        : `fitBounds|${viewportPlan.mode}|${(viewportPlan.boundsPoints || []).map(([la, ln]) => `${la.toFixed(4)},${ln.toFixed(4)}`).join(';')}|${viewportPlan.maxZoom}|${recenterTick}`;

    if (!isTemporarilyDetached && lastCameraSigRef.current !== cameraSig) {
      lastCameraSigRef.current = cameraSig;
      if (viewportPlan.action === 'setView' && viewportPlan.center) {
        map.setView(viewportPlan.center, viewportPlan.zoom ?? 16, { animate: true });
      } else if (
        viewportPlan.action === 'fitBounds' &&
        viewportPlan.boundsPoints &&
        viewportPlan.boundsPoints.length >= 2
      ) {
        map.fitBounds(viewportPlan.boundsPoints, {
          padding: viewportPlan.padding,
          maxZoom: viewportPlan.maxZoom,
          animate: true,
        });
      }
      const nextZoom = Number((viewportPlan.zoom ?? map.getZoom()).toFixed(1));
      setCurrentZoom((prev) => (prev === nextZoom ? prev : nextZoom));
    }
  }, [
    useLeafletFallback,
    center.lat,
    center.lng,
    originLat,
    originLng,
    originAddress,
    destLat,
    destLng,
    destAddress,
    driverLocLat,
    driverLocLng,
    assignedDriverId,
    assignedVehicleType,
    onlineDriversSig,
    rideStatus,
    safeRouteGeometry,
    safeApproachRouteGeometry,
    viewportPlan,
    showUserGpsDot,
    themeMode,
    mapStyle,
    isTemporarilyDetached,
    recenterTick,
    draggableOrigin,
    draggableDestination,
    mapClickTarget,
  ]);

  const isCityFocused =
    viewportPlan.mode === 'driver_street_follow' ||
    viewportPlan.mode === 'same_city_pickup' ||
    viewportPlan.mode === 'same_city_route';

  const hasApproachRoadPolyline = Boolean(
    safeApproachRouteGeometry && safeApproachRouteGeometry.length >= 2
  );

  const statusBadgeText =
    viewportPlan.mode === 'driver_street_follow'
      ? isPickupApproachPhaseLabel(rideStatus, prioritizePickupStop, hasApproachRoadPolyline)
      : viewportPlan.mode === 'same_city_pickup'
        ? prioritizePickupStop
          ? hasApproachRoadPolyline
            ? '1ª parada · Indo até o cliente'
            : 'Traçando vias até o cliente'
          : 'Motorista próximo ao embarque'
        : viewportPlan.mode === 'same_city_route'
          ? routeSource === 'road'
            ? 'Rota urbana traçada'
            : 'Mapa urbano · Pirapemas - MA'
          : routeSource === 'road'
            ? 'Rota regional traçada'
            : 'Pirapemas - MA';

  const onlineStreetCount = onlineDrivers.filter((d) => d.online && d.gpsActive).length;

  return (
    <div
      className={`relative w-full ${heightClass} ${
        isFullScreen
          ? 'rounded-none border-0'
          : 'rounded-2xl border pm-divider shadow-sm'
      } overflow-hidden pm-muted-well`}
      data-testid="osm-map-container"
      data-map-engine={useLeafletFallback ? 'leaflet' : 'maplibre'}
      data-map-style={mapStyle}
      data-map-theme={themeMode}
      data-map-3d={is3DEnabled ? 'on' : 'off'}
      data-zoom-mode={viewportPlan.mode}
      data-user-gps-dot={showUserGpsDot ? 'visible' : 'hidden'}
      data-map-zoom={currentZoom}
    >
      <div ref={containerRef} className="w-full h-full" />

      {mapClickTarget && (
        <div
          data-testid="map-click-target-banner"
          className="pointer-events-none absolute top-2.5 left-2.5 z-20 max-w-[calc(100%-8rem)]"
        >
          <div className="px-3 py-1.5 rounded-xl bg-[#1D63FF] text-white text-[11px] font-bold shadow-lg border border-blue-300/40">
            {mapClickTarget === 'origin'
              ? 'Toque no mapa para marcar a Partida'
              : 'Toque no mapa para marcar o Destino'}
          </div>
        </div>
      )}

      {/* Top-right floating Uber-style quick controls */}
      <div className="absolute top-2.5 left-2.5 right-2.5 z-20 flex flex-wrap items-center justify-end gap-1.5 sm:gap-2 pointer-events-none [&>button]:pointer-events-auto">
        {!useLeafletFallback && mapStyle === 'uber' && (
          <button
            type="button"
            data-testid="map-pitch-toggle"
            onClick={() => setIs3DEnabled((prev) => !prev)}
            aria-label={is3DEnabled ? 'Mudar mapa para visão 2D' : 'Mudar mapa para visão 3D'}
            className={`min-h-[34px] sm:min-h-[40px] px-2.5 sm:px-3 rounded-xl backdrop-blur-md border text-[11px] sm:text-xs font-bold flex items-center gap-1 sm:gap-1.5 shadow-md transition-colors whitespace-nowrap ${
              is3DEnabled
                ? 'bg-[#2563EB] border-[#2563EB] text-white'
                : 'bg-white/95 dark:bg-[#0F172A]/92 border-slate-900/12 dark:border-slate-700 text-slate-900 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-[#162133]'
            }`}
          >
            <Box className="w-3.5 h-3.5 shrink-0" />
            <span>{is3DEnabled ? '3D' : '2D'}</span>
          </button>
        )}

        <button
          type="button"
          data-testid="map-style-toggle"
          onClick={() => setMapStyle((prev) => (prev === 'uber' ? 'satellite' : 'uber'))}
          aria-label={
            mapStyle === 'satellite' ? 'Voltar para mapa de ruas' : 'Ativar visão por satélite'
          }
          className="min-h-[34px] sm:min-h-[40px] px-2.5 sm:px-3 rounded-xl bg-white/95 dark:bg-[#0F172A]/92 backdrop-blur-md border border-slate-900/12 dark:border-slate-700 text-[11px] sm:text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1 sm:gap-1.5 shadow-md hover:bg-slate-100 dark:hover:bg-[#162133] transition-colors whitespace-nowrap"
        >
          <Layers className="w-3.5 h-3.5 text-[#2563EB] dark:text-blue-400 shrink-0" />
          <span>{mapStyle === 'satellite' ? 'Mapa' : 'Satélite'}</span>
        </button>

        {viewportPlan.canToggleCityZoom && (
          <button
            type="button"
            data-testid="map-zoom-mode-toggle"
            onClick={() => {
              setIsTemporarilyDetached(false);
              setFocusPreference(isCityFocused ? 'full_route' : 'same_city');
            }}
            className="min-h-[34px] sm:min-h-[40px] px-2.5 sm:px-3 rounded-xl bg-white/95 dark:bg-[#0F172A]/92 backdrop-blur-md border border-slate-900/12 dark:border-slate-700 text-[11px] sm:text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1 sm:gap-1.5 shadow-md hover:bg-slate-100 dark:hover:bg-[#162133] transition-colors whitespace-nowrap"
          >
            {isCityFocused ? (
              <>
                <Maximize2 className="w-3.5 h-3.5 text-[#2563EB] dark:text-blue-400 shrink-0" />
                <span>Ver rota completa</span>
              </>
            ) : (
              <>
                <ZoomIn className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>{followDriverCenter ? 'Zoom nas vias' : 'Zoom na cidade'}</span>
              </>
            )}
          </button>
        )}

        {followDriverCenter ? (
          <button
            type="button"
            data-testid="map-recenter-driver-btn"
            onClick={triggerManualRecenter}
            aria-label="Centralizar mapa na minha posição"
            className={`min-h-[34px] sm:min-h-[40px] px-2.5 sm:px-3 rounded-xl backdrop-blur-md border text-[11px] sm:text-xs font-semibold flex items-center gap-1 sm:gap-1.5 shadow-md transition-colors whitespace-nowrap ${
              isTemporarilyDetached || focusPreference === 'full_route'
                ? 'bg-[#2563EB] border-[#2563EB] text-white'
                : 'bg-white/95 dark:bg-[#0F172A]/92 border-emerald-500/45 text-emerald-700 dark:text-emerald-300 hover:bg-slate-100 dark:hover:bg-[#162133]'
            }`}
          >
            <Crosshair className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
            <span>
              {isTemporarilyDetached || focusPreference === 'full_route'
                ? 'Centralizar'
                : 'Centralizado'}
            </span>
          </button>
        ) : (
          onRequestGps && (
            <button
              type="button"
              onClick={onRequestGps}
              aria-label="Centralizar na minha localização"
              className="min-h-[34px] sm:min-h-[40px] px-2.5 sm:px-3 rounded-xl bg-white/95 dark:bg-[#0F172A]/92 backdrop-blur-md border border-slate-900/12 dark:border-slate-700 text-[11px] sm:text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1 sm:gap-1.5 shadow-md hover:bg-slate-100 dark:hover:bg-[#162133] transition-colors whitespace-nowrap"
            >
              <Crosshair className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#2563EB] dark:text-blue-400 shrink-0" />
              <span className="hidden sm:inline">
                {gpsSource === 'gps' ? 'Minha localização' : 'Localizar'}
              </span>
              <span className="sm:hidden">GPS</span>
            </button>
          )
        )}

        {onToggleFullScreen && (
          <button
            type="button"
            data-testid="map-fullscreen-toggle"
            onClick={onToggleFullScreen}
            aria-label={isFullScreen ? 'Sair da tela cheia do mapa' : 'Abrir mapa em tela cheia'}
            className="min-h-[34px] sm:min-h-[40px] px-2.5 sm:px-3 rounded-xl bg-white/95 dark:bg-[#0F172A]/92 backdrop-blur-md border border-slate-900/12 dark:border-slate-700 text-[11px] sm:text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1 sm:gap-1.5 shadow-md hover:bg-slate-100 dark:hover:bg-[#162133] transition-colors whitespace-nowrap"
          >
            {isFullScreen ? (
              <>
                <Minimize2 className="w-3.5 h-3.5 text-[#2563EB] dark:text-blue-400 shrink-0" />
                <span>Sair</span>
              </>
            ) : (
              <>
                <Maximize2 className="w-3.5 h-3.5 text-[#2563EB] dark:text-blue-400 shrink-0" />
                <span>Tela cheia</span>
              </>
            )}
          </button>
        )}
      </div>

      {/* Bottom-left compact map status overlay (clean unboxed metadata) */}
      <div className="pointer-events-none absolute bottom-2.5 left-2.5 z-20 max-w-[calc(100%-6.25rem)]">
        <div className="px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-xl bg-white/95 dark:bg-[#0F172A]/92 backdrop-blur-md border border-slate-900/12 dark:border-slate-700 shadow-md flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] sm:text-[11px] text-slate-700 dark:text-slate-200 font-medium">
          <span className="font-semibold text-slate-900 dark:text-white whitespace-nowrap">
            {statusBadgeText}
          </span>
          {onlineStreetCount > 0 && (
            <span className="text-emerald-700 dark:text-emerald-400 font-semibold tabular-nums whitespace-nowrap">
              · {onlineStreetCount}{' '}
              {onlineStreetCount === 1
                ? 'motorista nas ruas'
                : 'motoristas nas ruas'}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
