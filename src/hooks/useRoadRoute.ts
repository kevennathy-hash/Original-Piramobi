import { useEffect, useRef, useState } from 'react';
import { fetchRoadRoute, type RoadRouteResult } from '../services/routingService';
import type { GeoPointData } from '../types';
import {
  loadOfflineRideRoute,
  resolveOfflineResilientRoute,
  saveOfflineRideRoute,
  type RideRouteStopPhase,
} from '../utils/offlineRouteStore';
import { calculateHaversineKm } from '../utils/rideEngine';
import { evaluateOffRouteRecalculation } from '../utils/routeNavigation';
import { shouldRefreshRoadRouteEstimate } from '../utils/smartRideTracking';

interface UseRoadRouteState {
  route: RoadRouteResult | null;
  loading: boolean;
  recalculating: boolean;
  etaAvailable: boolean;
  fetchedAtMs: number | null;
  usingOfflineSavedRoute: boolean;
}

export function useRoadRoute(
  origin?: Pick<GeoPointData, 'lat' | 'lng'> | null,
  destination?: Pick<GeoPointData, 'lat' | 'lng'> | null,
  options?: {
    throttleMovingOrigin?: boolean;
    rideId?: string;
    stopPhase?: RideRouteStopPhase;
    gpsAccuracyMeters?: number;
  }
): UseRoadRouteState {
  const throttleMovingOrigin = options?.throttleMovingOrigin ?? false;
  const rideId = options?.rideId;
  const stopPhase = options?.stopPhase;
  const gpsAccuracyMeters = options?.gpsAccuracyMeters;

  const lastFetchedRef = useRef<{
    origin: { lat: number; lng: number } | null;
    destination: { lat: number; lng: number } | null;
    fetchedAtMs: number | null;
  }>({ origin: null, destination: null, fetchedAtMs: null });
  const activeRouteCoordsRef = useRef<[number, number][] | null>(null);
  const lastOffRouteRecalcAtRef = useRef<number | null>(null);

  const [state, setState] = useState<UseRoadRouteState>(() => ({
    route:
      origin && destination
        ? {
            distanceKm: calculateHaversineKm(origin, destination),
            durationMinutes: null,
            coordinates: [],
            source: 'estimate',
          }
        : null,
    loading: false,
    recalculating: false,
    etaAvailable: false,
    fetchedAtMs: null,
    usingOfflineSavedRoute: false,
  }));

  const oLat = origin?.lat;
  const oLng = origin?.lng;
  const dLat = destination?.lat;
  const dLng = destination?.lng;

  useEffect(() => {
    if (oLat === undefined || oLng === undefined || dLat === undefined || dLng === undefined) {
      lastFetchedRef.current = { origin: null, destination: null, fetchedAtMs: null };
      activeRouteCoordsRef.current = null;
      lastOffRouteRecalcAtRef.current = null;
      setState({
        route: null,
        loading: false,
        recalculating: false,
        etaAvailable: false,
        fetchedAtMs: null,
        usingOfflineSavedRoute: false,
      });
      return;
    }

    const originPt = { lat: oLat, lng: oLng };
    const destPt = { lat: dLat, lng: dLng };
    const nowMs = Date.now();

    const offRouteEval =
      throttleMovingOrigin && activeRouteCoordsRef.current
        ? evaluateOffRouteRecalculation({
            driverPoint: originPt,
            routeCoordinates: activeRouteCoordsRef.current,
            lastRecalcAtMs: lastOffRouteRecalcAtRef.current,
            nowMs,
            gpsAccuracyMeters,
          })
        : null;
    const isOffRoute = Boolean(offRouteEval?.offRoute);

    if (
      throttleMovingOrigin &&
      !isOffRoute &&
      !shouldRefreshRoadRouteEstimate({
        origin: originPt,
        destination: destPt,
        lastOrigin: lastFetchedRef.current.origin,
        lastDestination: lastFetchedRef.current.destination,
        lastFetchedAtMs: lastFetchedRef.current.fetchedAtMs,
        nowMs,
      })
    ) {
      return;
    }

    if (isOffRoute) {
      lastOffRouteRecalcAtRef.current = nowMs;
    }

    const savedOffline =
      rideId && stopPhase ? loadOfflineRideRoute(rideId, stopPhase, nowMs) : null;

    // Immediately serve offline-preserved polyline if device is offline so map stays crisp with 0 network wait
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      const offlineResolved = resolveOfflineResilientRoute({
        liveRoute: null,
        fallbackStoredRoute: savedOffline,
        origin: originPt,
        destination: destPt,
      });
      if (offlineResolved.route) {
        activeRouteCoordsRef.current =
          offlineResolved.route.coordinates.length >= 2
            ? offlineResolved.route.coordinates
            : activeRouteCoordsRef.current;
        setState((prev) => ({
          route:
            offlineResolved.route ||
            prev.route || {
              distanceKm: calculateHaversineKm(originPt, destPt),
              durationMinutes: null,
              coordinates: [],
              source: 'estimate',
            },
          loading: false,
          recalculating: false,
          etaAvailable: false,
          fetchedAtMs: prev.fetchedAtMs,
          usingOfflineSavedRoute: offlineResolved.usingOfflineSavedRoute,
        }));
        return;
      }
    }

    const controller = new AbortController();
    setState((prev) => {
      const preserved = resolveOfflineResilientRoute({
        liveRoute: prev.route,
        fallbackStoredRoute: savedOffline,
        origin: originPt,
        destination: destPt,
      });
      return {
        route:
          preserved.route || {
            distanceKm: calculateHaversineKm(originPt, destPt),
            durationMinutes: null,
            coordinates: [],
            source: 'estimate',
          },
        loading: true,
        recalculating: isOffRoute,
        etaAvailable:
          preserved.route?.source === 'road' &&
          preserved.route.durationMinutes !== null &&
          !preserved.usingOfflineSavedRoute,
        fetchedAtMs: prev.fetchedAtMs,
        usingOfflineSavedRoute: preserved.usingOfflineSavedRoute,
      };
    });

    const timer = window.setTimeout(async () => {
      const result = await fetchRoadRoute(originPt, destPt, {
        signal: controller.signal,
        bypassCache: isOffRoute,
      });
      if (!controller.signal.aborted) {
        const fetchedAtMs = Date.now();
        if (result.source === 'road' && result.coordinates.length >= 2) {
          activeRouteCoordsRef.current = result.coordinates;
          if (rideId && stopPhase) {
            saveOfflineRideRoute({
              rideId,
              phase: stopPhase,
              route: result,
              nowMs: fetchedAtMs,
            });
          }
          lastFetchedRef.current = {
            origin: originPt,
            destination: destPt,
            fetchedAtMs,
          };
          setState({
            route: result,
            loading: false,
            recalculating: false,
            etaAvailable: result.durationMinutes !== null,
            fetchedAtMs,
            usingOfflineSavedRoute: false,
          });
          return;
        }

        // OSRM unavailable or offline: preserve existing/disk road polyline instead of erasing it
        setState((prev) => {
          const fallbackStored =
            savedOffline ||
            (prev.route?.source === 'road' && prev.route.coordinates.length >= 2
              ? {
                  rideId: rideId || '',
                  phase: stopPhase || 'destination',
                  coordinates: prev.route.coordinates,
                  distanceKm: prev.route.distanceKm,
                  durationMinutes: prev.route.durationMinutes,
                  savedAtMs: fetchedAtMs,
                }
              : null);
          const preserved = resolveOfflineResilientRoute({
            liveRoute: result,
            fallbackStoredRoute: fallbackStored,
            origin: originPt,
            destination: destPt,
          });
          return {
            route: preserved.route || result,
            loading: false,
            recalculating: false,
            etaAvailable: false,
            fetchedAtMs: prev.fetchedAtMs,
            usingOfflineSavedRoute: preserved.usingOfflineSavedRoute,
          };
        });
      }
    }, isOffRoute ? 100 : 250);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [oLat, oLng, dLat, dLng, throttleMovingOrigin, rideId, stopPhase, gpsAccuracyMeters]);

  return state;
}
