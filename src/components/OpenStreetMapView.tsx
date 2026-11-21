import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { Crosshair, Maximize2, ZoomIn } from 'lucide-react';
import type { GeoPointData, OnlineDriverPresence, RideStatus, VehicleCategory } from '../types';
import {
  computeMapViewportPlan,
  type MapFocusPreference,
} from '../utils/mapFraming';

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
  heightClass?: string;
}

function createDriverCarIcon() {
  return L.divIcon({
    className: 'piramobi-map-pin-driver',
    html: `
      <div style="position:relative;display:flex;align-items:center;justify-content:center;width:40px;height:40px;">
        <div style="position:absolute;inset:0;border-radius:9999px;background:rgba(5,150,105,0.22);"></div>
        <div style="position:relative;display:flex;align-items:center;justify-content:center;width:32px;height:32px;border-radius:9999px;background:#059669;border:2.5px solid #FFFFFF;box-shadow:0 4px 14px rgba(5,150,105,0.45);">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"/>
            <circle cx="7" cy="17" r="2"/>
            <path d="M9 17h6"/>
            <circle cx="17" cy="17" r="2"/>
          </svg>
        </div>
      </div>
    `,
    iconSize: [40, 40],
    iconAnchor: [20, 20],
    popupAnchor: [0, -18],
  });
}

function createDriverMotoIcon() {
  return L.divIcon({
    className: 'piramobi-map-pin-driver-moto',
    html: `
      <div style="position:relative;display:flex;align-items:center;justify-content:center;width:40px;height:40px;">
        <div style="position:absolute;inset:0;border-radius:9999px;background:rgba(5,150,105,0.22);"></div>
        <div style="position:relative;display:flex;align-items:center;justify-content:center;width:32px;height:32px;border-radius:9999px;background:#059669;border:2.5px solid #FFFFFF;box-shadow:0 4px 14px rgba(5,150,105,0.45);">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="5.5" cy="17.5" r="3.5"/>
            <circle cx="18.5" cy="17.5" r="3.5"/>
            <path d="M15 6a1 1 0 1 0 0-2 1 1 0 0 0 0 2zm-3 11.5V14l-3-3 4-3 2 3h2"/>
          </svg>
        </div>
      </div>
    `,
    iconSize: [40, 40],
    iconAnchor: [20, 20],
    popupAnchor: [0, -18],
  });
}

function createOnlineStreetCarIcon() {
  return L.divIcon({
    className: 'piramobi-map-pin-online-driver',
    html: `
      <div style="position:relative;display:flex;align-items:center;justify-content:center;width:32px;height:32px;">
        <div style="display:flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:9999px;background:#0A0D14;border:2px solid #FFFFFF;box-shadow:0 3px 10px rgba(10,13,20,0.32);">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"/>
            <circle cx="7" cy="17" r="2"/>
            <path d="M9 17h6"/>
            <circle cx="17" cy="17" r="2"/>
          </svg>
        </div>
        <span style="position:absolute;top:1px;right:1px;width:9px;height:9px;border-radius:9999px;background:#10B981;border:1.5px solid #FFFFFF;"></span>
      </div>
    `,
    iconSize: [32, 32],
    iconAnchor: [16, 16],
    popupAnchor: [0, -14],
  });
}

function createOnlineStreetMotoIcon() {
  return L.divIcon({
    className: 'piramobi-map-pin-online-moto',
    html: `
      <div style="position:relative;display:flex;align-items:center;justify-content:center;width:32px;height:32px;">
        <div style="display:flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:9999px;background:#D97706;border:2px solid #FFFFFF;box-shadow:0 3px 10px rgba(217,119,6,0.38);">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="5.5" cy="17.5" r="3.5"/>
            <circle cx="18.5" cy="17.5" r="3.5"/>
            <path d="M15 6a1 1 0 1 0 0-2 1 1 0 0 0 0 2zm-3 11.5V14l-3-3 4-3 2 3h2"/>
          </svg>
        </div>
        <span style="position:absolute;top:1px;right:1px;width:9px;height:9px;border-radius:9999px;background:#10B981;border:1.5px solid #FFFFFF;"></span>
      </div>
    `,
    iconSize: [32, 32],
    iconAnchor: [16, 16],
    popupAnchor: [0, -14],
  });
}

function createPassengerPinIcon() {
  return L.divIcon({
    className: 'piramobi-map-pin-passenger',
    html: `
      <div style="display:flex;flex-direction:column;align-items:center;">
        <div style="display:flex;align-items:center;justify-content:center;width:34px;height:34px;border-radius:9999px;background:#0A0D14;border:2.5px solid #FFFFFF;box-shadow:0 4px 14px rgba(10,13,20,0.38);">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="12" cy="7.5" r="3.5"/>
            <path d="M5 20v-1.5a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5V20"/>
          </svg>
        </div>
        <div style="width:0;height:0;border-left:6px solid transparent;border-right:6px solid transparent;border-top:7px solid #0A0D14;margin-top:-2px;"></div>
      </div>
    `,
    iconSize: [34, 41],
    iconAnchor: [17, 40],
    popupAnchor: [0, -36],
  });
}

function createDestinationPinIcon() {
  return L.divIcon({
    className: 'piramobi-map-pin-destination',
    html: `
      <div style="display:flex;flex-direction:column;align-items:center;">
        <div style="display:flex;align-items:center;justify-content:center;width:34px;height:34px;border-radius:9999px;background:#2563EB;border:2.5px solid #FFFFFF;box-shadow:0 4px 14px rgba(37,99,235,0.42);">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#FFFFFF" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/>
            <line x1="4" y1="22" x2="4" y2="15"/>
          </svg>
        </div>
        <div style="width:0;height:0;border-left:6px solid transparent;border-right:6px solid transparent;border-top:7px solid #2563EB;margin-top:-2px;"></div>
      </div>
    `,
    iconSize: [34, 41],
    iconAnchor: [17, 40],
    popupAnchor: [0, -36],
  });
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
  heightClass = 'h-[320px] lg:h-[520px]',
}: OpenStreetMapViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const [focusPreference, setFocusPreference] = useState<MapFocusPreference>('auto');
  const [currentZoom, setCurrentZoom] = useState<number>(15);

  // Reset manual toggle back to auto whenever the ride phase changes
  useEffect(() => {
    setFocusPreference('auto');
  }, [rideStatus]);

  const viewportPlan = useMemo(
    () =>
      computeMapViewportPlan({
        center,
        origin,
        destination,
        driverLocation,
        rideStatus,
        routeGeometry,
        approachRouteGeometry,
        focusPreference,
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
      routeGeometry,
      approachRouteGeometry,
      focusPreference,
    ]
  );

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [center.lat, center.lng],
      zoom: 15,
      zoomControl: true,
      attributionControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
      maxZoom: 19,
    }).addTo(map);

    map.on('zoomend', () => {
      setCurrentZoom(map.getZoom());
    });

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();

    const hasRoadPolyline = Array.isArray(routeGeometry) && routeGeometry.length >= 2;
    if (hasRoadPolyline) {
      L.polyline(routeGeometry, {
        color: '#2563EB',
        weight: 5,
        opacity: viewportPlan.mode === 'same_city_pickup' ? 0.5 : 0.9,
        lineJoin: 'round',
        lineCap: 'round',
      }).addTo(group);
    } else if (origin && destination) {
      L.polyline(
        [
          [origin.lat, origin.lng],
          [destination.lat, destination.lng],
        ],
        {
          color: '#2563EB',
          weight: 4,
          opacity: viewportPlan.mode === 'same_city_pickup' ? 0.45 : 0.75,
          dashArray: '8 8',
        }
      ).addTo(group);
    }

    // Highlight driver -> passenger approach road route in emerald when driver is approaching in same city
    const hasApproachPolyline =
      Array.isArray(approachRouteGeometry) && approachRouteGeometry.length >= 2;
    if (hasApproachPolyline) {
      L.polyline(approachRouteGeometry, {
        color: '#059669',
        weight: 5,
        opacity: 0.95,
        lineJoin: 'round',
        lineCap: 'round',
      }).addTo(group);
    } else if (
      viewportPlan.mode === 'same_city_pickup' &&
      driverLocation &&
      origin
    ) {
      L.polyline(
        [
          [driverLocation.lat, driverLocation.lng],
          [origin.lat, origin.lng],
        ],
        {
          color: '#059669',
          weight: 4,
          opacity: 0.85,
          dashArray: '6 6',
        }
      ).addTo(group);
    }

    if (origin) {
      L.marker([origin.lat, origin.lng], {
        icon: createPassengerPinIcon(),
      })
        .bindPopup(`<strong>Passageiro (Origem)</strong><br/>${origin.address}`)
        .addTo(group);
    }

    if (destination) {
      L.marker([destination.lat, destination.lng], {
        icon: createDestinationPinIcon(),
      })
        .bindPopup(`<strong>Destino</strong><br/>${destination.address}`)
        .addTo(group);
    }

    // Render all online drivers with active GPS on the streets (excluding assigned ride driver already shown in green)
    const activeStreetDrivers = onlineDrivers.filter(
      (d) => d.online && d.gpsActive && (!assignedDriverId || d.uid !== assignedDriverId)
    );
    activeStreetDrivers.forEach((d) => {
      const isMoto = d.vehicleType === 'moto';
      L.marker([d.lat, d.lng], {
        icon: isMoto ? createOnlineStreetMotoIcon() : createOnlineStreetCarIcon(),
      })
        .bindPopup(
          `<strong>${isMoto ? 'Mototáxi online' : 'Motorista online'}</strong><br/>${d.vehicleLabel || 'Disponível em Pirapemas - MA'}`
        )
        .addTo(group);
    });

    if (driverLocation) {
      const isAssignedMoto = assignedVehicleType === 'moto';
      L.marker([driverLocation.lat, driverLocation.lng], {
        icon: isAssignedMoto ? createDriverMotoIcon() : createDriverCarIcon(),
      })
        .bindPopup(`<strong>${isAssignedMoto ? 'Mototáxi PiraMobi' : 'Motorista PiraMobi'}</strong>`)
        .addTo(group);
    }

    if (viewportPlan.mode === 'center_default') {
      L.circleMarker([center.lat, center.lng], {
        radius: 8,
        fillColor: '#2563EB',
        color: '#FFFFFF',
        weight: 3,
        fillOpacity: 1,
      }).addTo(group);
    }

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

    setCurrentZoom(map.getZoom());
  }, [
    center.lat,
    center.lng,
    origin,
    destination,
    driverLocation,
    assignedDriverId,
    assignedVehicleType,
    onlineDrivers,
    routeGeometry,
    approachRouteGeometry,
    viewportPlan,
  ]);

  const isCityFocused =
    viewportPlan.mode === 'same_city_pickup' || viewportPlan.mode === 'same_city_route';

  const statusBadgeText =
    viewportPlan.mode === 'same_city_pickup'
      ? 'Motorista próximo ao embarque'
      : viewportPlan.mode === 'same_city_route'
        ? routeSource === 'road'
          ? 'Rota urbana calculada'
          : 'Mapa urbano · Pirapemas - MA'
        : routeSource === 'road'
          ? 'Rota calculada · Pirapemas - MA'
          : 'Mapa em tempo real · Pirapemas - MA';

  return (
    <div
      className={`relative w-full ${heightClass} rounded-2xl overflow-hidden border pm-divider pm-muted-well`}
      data-testid="osm-map-container"
      data-zoom-mode={viewportPlan.mode}
      data-map-zoom={currentZoom}
    >
      <div ref={containerRef} className="w-full h-full" />

      <div className="absolute top-3 right-3 z-20 flex flex-wrap items-center justify-end gap-2">
        {viewportPlan.canToggleCityZoom && (
          <button
            type="button"
            onClick={() =>
              setFocusPreference(isCityFocused ? 'full_route' : 'same_city')
            }
            className="min-h-[40px] px-3 rounded-xl bg-[#0F172A]/90 backdrop-blur-sm border border-slate-700 text-xs font-semibold text-white flex items-center gap-1.5 shadow-sm hover:bg-[#162133] transition-colors"
          >
            {isCityFocused ? (
              <>
                <Maximize2 className="w-3.5 h-3.5 text-blue-400" />
                <span>Ver rota completa</span>
              </>
            ) : (
              <>
                <ZoomIn className="w-3.5 h-3.5 text-emerald-400" />
                <span>Zoom na cidade</span>
              </>
            )}
          </button>
        )}

        {onRequestGps && (
          <button
            type="button"
            onClick={onRequestGps}
            aria-label="Centralizar na minha localização GPS"
            className="min-h-[40px] px-3 rounded-xl bg-[#0F172A]/90 backdrop-blur-sm border border-slate-700 text-xs font-semibold text-slate-100 flex items-center gap-1.5 shadow-sm hover:bg-[#162133] transition-colors"
          >
            <Crosshair className="w-4 h-4 text-blue-400" />
            <span>{gpsSource === 'gps' ? 'GPS ativo' : 'Usar GPS'}</span>
          </button>
        )}
      </div>

      <div className="absolute bottom-3 left-3 z-20 flex flex-wrap items-center gap-2">
        <div className="px-3 py-1.5 rounded-lg bg-[#0F172A]/90 backdrop-blur-sm border border-slate-700 text-[11px] text-slate-200 font-medium">
          {statusBadgeText}
        </div>
        {onlineDrivers.filter((d) => d.online && d.gpsActive).length > 0 && (
          <div className="px-3 py-1.5 rounded-lg bg-[#0F172A]/90 backdrop-blur-sm border border-slate-700 text-[11px] text-white font-semibold flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-400" aria-hidden="true" />
            <span>
              {onlineDrivers.filter((d) => d.online && d.gpsActive).length}{' '}
              {onlineDrivers.filter((d) => d.online && d.gpsActive).length === 1
                ? 'motorista online nas ruas'
                : 'motoristas online nas ruas'}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
