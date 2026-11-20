import { useCallback, useEffect, useState } from 'react';
import { DEFAULT_CITY_CENTER } from '../constants';

export interface GeolocationState {
  lat: number;
  lng: number;
  source: 'gps' | 'default';
  loading: boolean;
  error: string | null;
}

export function useGeolocation(watch = false) {
  const [geo, setGeo] = useState<GeolocationState>({
    lat: DEFAULT_CITY_CENTER.lat,
    lng: DEFAULT_CITY_CENTER.lng,
    source: 'default',
    loading: false,
    error: null,
  });

  const requestLocation = useCallback(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGeo((prev) => ({
        ...prev,
        source: 'default',
        loading: false,
        error: 'GPS indisponível neste navegador. Usando referência central de Pirapemas - MA.',
      }));
      return;
    }

    setGeo((prev) => ({ ...prev, loading: true, error: null }));
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setGeo({
          lat: Number(position.coords.latitude.toFixed(6)),
          lng: Number(position.coords.longitude.toFixed(6)),
          source: 'gps',
          loading: false,
          error: null,
        });
      },
      () => {
        setGeo((prev) => ({
          ...prev,
          source: 'default',
          loading: false,
          error: 'Permissão de localização não concedida. Usando Pirapemas - MA como referência.',
        }));
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 15000 }
    );
  }, []);

  useEffect(() => {
    if (!watch || typeof navigator === 'undefined' || !navigator.geolocation) return;
    const watchId = navigator.geolocation.watchPosition(
      (position) => {
        setGeo({
          lat: Number(position.coords.latitude.toFixed(6)),
          lng: Number(position.coords.longitude.toFixed(6)),
          source: 'gps',
          loading: false,
          error: null,
        });
      },
      () => {
        // Keep current fallback coordinates silently
      },
      { enableHighAccuracy: true, maximumAge: 10000 }
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [watch]);

  return { ...geo, requestLocation };
}
