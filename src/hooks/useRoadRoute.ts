import { useEffect, useState } from 'react';
import { fetchRoadRoute, type RoadRouteResult } from '../services/routingService';
import type { GeoPointData } from '../types';
import { calculateHaversineKm } from '../utils/rideEngine';

interface UseRoadRouteState {
  route: RoadRouteResult | null;
  loading: boolean;
}

export function useRoadRoute(
  origin?: Pick<GeoPointData, 'lat' | 'lng'> | null,
  destination?: Pick<GeoPointData, 'lat' | 'lng'> | null
): UseRoadRouteState {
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
  }));

  const oLat = origin?.lat;
  const oLng = origin?.lng;
  const dLat = destination?.lat;
  const dLng = destination?.lng;

  useEffect(() => {
    if (oLat === undefined || oLng === undefined || dLat === undefined || dLng === undefined) {
      setState({ route: null, loading: false });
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
    }));

    const timer = window.setTimeout(async () => {
      const result = await fetchRoadRoute(
        { lat: oLat, lng: oLng },
        { lat: dLat, lng: dLng },
        controller.signal
      );
      if (!controller.signal.aborted) {
        setState({ route: result, loading: false });
      }
    }, 200);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [oLat, oLng, dLat, dLng]);

  return state;
}
