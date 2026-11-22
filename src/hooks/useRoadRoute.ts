import { useEffect, useRef, useState } from 'react';
import { fetchRoadRoute, type RoadRouteResult } from '../services/routingService';
import type { GeoPointData } from '../types';
import { calculateHaversineKm } from '../utils/rideEngine';
import { shouldRefreshRoadRouteEstimate } from '../utils/smartRideTracking';

interface UseRoadRouteState {
  route: RoadRouteResult | null;
  loading: boolean;
  etaAvailable: boolean;
  fetchedAtMs: number | null;
}

export function useRoadRoute(
  origin?: Pick<GeoPointData, 'lat' | 'lng'> | null,
  destination?: Pick<GeoPointData, 'lat' | 'lng'> | null,
  options?: { throttleMovingOrigin?: boolean }
): UseRoadRouteState {
  const throttleMovingOrigin = options?.throttleMovingOrigin ?? false;
  const lastFetchedRef = useRef<{
    origin: { lat: number; lng: number } | null;
    destination: { lat: number; lng: number } | null;
    fetchedAtMs: number | null;
  }>({ origin: null, destination: null, fetchedAtMs: null });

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
    etaAvailable: false,
    fetchedAtMs: null,
  }));

  const oLat = origin?.lat;
  const oLng = origin?.lng;
  const dLat = destination?.lat;
  const dLng = destination?.lng;

  useEffect(() => {
    if (oLat === undefined || oLng === undefined || dLat === undefined || dLng === undefined) {
      lastFetchedRef.current = { origin: null, destination: null, fetchedAtMs: null };
      setState({ route: null, loading: false, etaAvailable: false, fetchedAtMs: null });
      return;
    }

    const nowMs = Date.now();
    if (
      throttleMovingOrigin &&
      !shouldRefreshRoadRouteEstimate({
        origin: { lat: oLat, lng: oLng },
        destination: { lat: dLat, lng: dLng },
        lastOrigin: lastFetchedRef.current.origin,
        lastDestination: lastFetchedRef.current.destination,
        lastFetchedAtMs: lastFetchedRef.current.fetchedAtMs,
        nowMs,
      })
    ) {
      return;
    }

    const controller = new AbortController();
    setState((prev) => ({
      route: prev.route || {
        distanceKm: calculateHaversineKm({ lat: oLat, lng: oLng }, { lat: dLat, lng: dLng }),
        durationMinutes: null,
        coordinates: [],
        source: 'estimate',
      },
      loading: true,
      etaAvailable: prev.route?.source === 'road' && prev.route.durationMinutes !== null,
      fetchedAtMs: prev.fetchedAtMs,
    }));

    const timer = window.setTimeout(async () => {
      const result = await fetchRoadRoute(
        { lat: oLat, lng: oLng },
        { lat: dLat, lng: dLng },
        controller.signal
      );
      if (!controller.signal.aborted) {
        const fetchedAtMs = Date.now();
        lastFetchedRef.current = {
          origin: { lat: oLat, lng: oLng },
          destination: { lat: dLat, lng: dLng },
          fetchedAtMs,
        };
        setState({
          route: result,
          loading: false,
          etaAvailable: result.source === 'road' && result.durationMinutes !== null,
          fetchedAtMs,
        });
      }
    }, 250);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [oLat, oLng, dLat, dLng, throttleMovingOrigin]);

  return state;
}
