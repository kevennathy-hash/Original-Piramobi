import type { RideStatus } from '../types';

/**
 * Raio máximo (em km) para considerar que o motorista está na mesma cidade
 * que o passageiro (ou que origem e destino estão dentro do mesmo município).
 */
export const SAME_CITY_RADIUS_KM = 15;

export type MapFocusPreference = 'auto' | 'same_city' | 'full_route';

export const DRIVER_STREET_INLINE_ZOOM = 17;
export const DRIVER_STREET_FULLSCREEN_ZOOM = 17.5;

export type ResolvedMapZoomMode =
  | 'driver_street_follow'
  | 'same_city_pickup'
  | 'same_city_route'
  | 'full_route'
  | 'single_point'
  | 'center_default';

export interface LatLngPoint {
  lat: number;
  lng: number;
}

export interface MapViewportPlan {
  mode: ResolvedMapZoomMode;
  isDriverInSameCity: boolean;
  isLocalCityRoute: boolean;
  canToggleCityZoom: boolean;
  action: 'setView' | 'fitBounds';
  center?: [number, number];
  zoom?: number;
  boundsPoints?: [number, number][];
  maxZoom: number;
  padding: [number, number];
}

const PICKUP_APPROACH_STATUSES: RideStatus[] = [
  'accepted',
  'driver_en_route',
  'driver_arriving',
  'driver_nearby',
  'driver_arrived',
];

export function calculateRawDistanceKm(a: LatLngPoint, b: LatLngPoint): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return R * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export function isWithinSameCity(
  a?: LatLngPoint | null,
  b?: LatLngPoint | null,
  radiusKm = SAME_CITY_RADIUS_KM
): boolean {
  if (!a || !b) return false;
  return calculateRawDistanceKm(a, b) <= radiusKm;
}

export function isPickupApproachPhase(status?: RideStatus | null): boolean {
  return Boolean(status && PICKUP_APPROACH_STATUSES.includes(status));
}

function collectBoundsCorners(
  points: [number, number][]
): [number, number][] {
  if (points.length <= 2) return points;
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
    [maxLat, maxLng],
    [minLat, minLng],
  ];
}

export function computeMapViewportPlan(params: {
  center: LatLngPoint;
  origin?: LatLngPoint | null;
  destination?: LatLngPoint | null;
  driverLocation?: LatLngPoint | null;
  rideStatus?: RideStatus | null;
  routeGeometry?: [number, number][] | null;
  approachRouteGeometry?: [number, number][] | null;
  focusPreference?: MapFocusPreference;
  prioritizePickupStop?: boolean;
  followDriverCenter?: boolean;
  isFullScreen?: boolean;
}): MapViewportPlan {
  const {
    center,
    origin,
    destination,
    driverLocation,
    rideStatus,
    routeGeometry,
    approachRouteGeometry,
    focusPreference = 'auto',
    prioritizePickupStop = false,
    followDriverCenter = false,
    isFullScreen = false,
  } = params;

  const isDriverInSameCity = isWithinSameCity(driverLocation, origin);
  const isLocalCityRoute = isWithinSameCity(origin, destination);
  const isIntercityTrip = Boolean(origin && destination && !isLocalCityRoute);
  const isApproach = isPickupApproachPhase(rideStatus);

  // Driver navigation mode: keep map continuously centered on driver at street-level zoom so streets/vias are clearly visible
  if (followDriverCenter && focusPreference !== 'full_route') {
    const driverAnchor = driverLocation || center;
    return {
      mode: 'driver_street_follow',
      isDriverInSameCity,
      isLocalCityRoute,
      canToggleCityZoom: Boolean(origin && destination),
      action: 'setView',
      center: [driverAnchor.lat, driverAnchor.lng],
      zoom: isFullScreen ? DRIVER_STREET_FULLSCREEN_ZOOM : DRIVER_STREET_INLINE_ZOOM,
      maxZoom: 18,
      padding: [40, 40],
    };
  }

  // User can toggle between same-city zoom and full route whenever pickup focus differs from full trip
  const canToggleCityZoom =
    (followDriverCenter && Boolean(origin && destination)) ||
    (Boolean(origin && destination) &&
      (isIntercityTrip
        ? isDriverInSameCity || (prioritizePickupStop && isApproach)
        : prioritizePickupStop && isApproach));

  // Driver pickup-first mode: before passenger boards, point FIRST to customer pickup address
  if (prioritizePickupStop && isApproach && origin && focusPreference !== 'full_route') {
    if (driverLocation) {
      const distanceDriverToOrigin = calculateRawDistanceKm(driverLocation, origin);
      if (
        distanceDriverToOrigin < 0.06 &&
        (!approachRouteGeometry || approachRouteGeometry.length < 2)
      ) {
        return {
          mode: 'same_city_pickup',
          isDriverInSameCity,
          isLocalCityRoute,
          canToggleCityZoom,
          action: 'setView',
          center: [
            (driverLocation.lat + origin.lat) / 2,
            (driverLocation.lng + origin.lng) / 2,
          ],
          zoom: 17,
          maxZoom: 17,
          padding: [40, 40],
        };
      }

      const pickupPoints: [number, number][] = [
        [driverLocation.lat, driverLocation.lng],
        [origin.lat, origin.lng],
      ];
      if (approachRouteGeometry && approachRouteGeometry.length >= 2) {
        pickupPoints.push(...collectBoundsCorners(approachRouteGeometry));
      }
      return {
        mode: 'same_city_pickup',
        isDriverInSameCity,
        isLocalCityRoute,
        canToggleCityZoom,
        action: 'fitBounds',
        boundsPoints: pickupPoints,
        maxZoom: 17,
        padding: [48, 48],
      };
    }

    // Even before driver GPS locks in, point camera first to customer pickup address
    return {
      mode: 'same_city_pickup',
      isDriverInSameCity,
      isLocalCityRoute,
      canToggleCityZoom,
      action: 'setView',
      center: [origin.lat, origin.lng],
      zoom: 16,
      maxZoom: 17,
      padding: [40, 40],
    };
  }

  const shouldFocusSameCityPickup =
    isDriverInSameCity &&
    (focusPreference === 'same_city' ||
      (focusPreference === 'auto' && (isApproach || !destination)));

  // 1. Driver is in the same city as the passenger and approaching/waiting (or user requested city zoom)
  if (shouldFocusSameCityPickup && driverLocation && origin) {
    const distanceDriverToOrigin = calculateRawDistanceKm(driverLocation, origin);

    // If destination is also in the same city and user is in auto mode, include destination so local route is fully framed at street zoom
    if (isLocalCityRoute && destination && focusPreference === 'auto') {
      const pts: [number, number][] = [
        [driverLocation.lat, driverLocation.lng],
        [origin.lat, origin.lng],
        [destination.lat, destination.lng],
      ];
      if (routeGeometry && routeGeometry.length >= 2) {
        pts.push(...collectBoundsCorners(routeGeometry));
      }
      if (approachRouteGeometry && approachRouteGeometry.length >= 2) {
        pts.push(...collectBoundsCorners(approachRouteGeometry));
      }
      return {
        mode: 'same_city_route',
        isDriverInSameCity,
        isLocalCityRoute,
        canToggleCityZoom,
        action: 'fitBounds',
        boundsPoints: pts,
        maxZoom: 17,
        padding: [40, 40],
      };
    }

    // Very close or identical coordinates (< 60m): center cleanly at street zoom 17
    if (
      distanceDriverToOrigin < 0.06 &&
      (!approachRouteGeometry || approachRouteGeometry.length < 2)
    ) {
      return {
        mode: 'same_city_pickup',
        isDriverInSameCity,
        isLocalCityRoute,
        canToggleCityZoom,
        action: 'setView',
        center: [
          (driverLocation.lat + origin.lat) / 2,
          (driverLocation.lng + origin.lng) / 2,
        ],
        zoom: 17,
        maxZoom: 17,
        padding: [40, 40],
      };
    }

    const pickupPoints: [number, number][] = [
      [driverLocation.lat, driverLocation.lng],
      [origin.lat, origin.lng],
    ];
    if (approachRouteGeometry && approachRouteGeometry.length >= 2) {
      pickupPoints.push(...collectBoundsCorners(approachRouteGeometry));
    }

    return {
      mode: 'same_city_pickup',
      isDriverInSameCity,
      isLocalCityRoute,
      canToggleCityZoom,
      action: 'fitBounds',
      boundsPoints: pickupPoints,
      maxZoom: 17,
      padding: [48, 48],
    };
  }

  // 2. Full route framing (street zoom 17 for local same-city routes, regional zoom 15 for intercity)
  const allPoints: [number, number][] = [];
  if (origin) allPoints.push([origin.lat, origin.lng]);
  if (destination) allPoints.push([destination.lat, destination.lng]);
  if (driverLocation) allPoints.push([driverLocation.lat, driverLocation.lng]);
  if (routeGeometry && routeGeometry.length >= 2) {
    allPoints.push(...collectBoundsCorners(routeGeometry));
  }
  if (approachRouteGeometry && approachRouteGeometry.length >= 2) {
    allPoints.push(...collectBoundsCorners(approachRouteGeometry));
  }

  if (allPoints.length === 0) {
    return {
      mode: 'center_default',
      isDriverInSameCity,
      isLocalCityRoute,
      canToggleCityZoom,
      action: 'setView',
      center: [center.lat, center.lng],
      zoom: 15,
      maxZoom: 16,
      padding: [40, 40],
    };
  }

  if (allPoints.length === 1) {
    return {
      mode: 'single_point',
      isDriverInSameCity,
      isLocalCityRoute,
      canToggleCityZoom,
      action: 'setView',
      center: allPoints[0],
      zoom: 16,
      maxZoom: 17,
      padding: [40, 40],
    };
  }

  // Check if all points are practically identical (< 60m apart)
  const corners = collectBoundsCorners(allPoints);
  const spanKm = calculateRawDistanceKm(
    { lat: corners[0][0], lng: corners[0][1] },
    { lat: corners[1][0], lng: corners[1][1] }
  );
  if (spanKm < 0.06) {
    return {
      mode: isLocalCityRoute ? 'same_city_route' : 'single_point',
      isDriverInSameCity,
      isLocalCityRoute,
      canToggleCityZoom,
      action: 'setView',
      center: allPoints[0],
      zoom: 17,
      maxZoom: 17,
      padding: [40, 40],
    };
  }

  return {
    mode: isLocalCityRoute ? 'same_city_route' : 'full_route',
    isDriverInSameCity,
    isLocalCityRoute,
    canToggleCityZoom,
    action: 'fitBounds',
    boundsPoints: allPoints,
    maxZoom: isLocalCityRoute ? 17 : 15,
    padding: isLocalCityRoute ? [40, 40] : [44, 44],
  };
}
