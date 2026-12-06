import { useCallback, useEffect, useState } from 'react';
import { DEFAULT_CITY_CENTER } from '../constants';
import { registerMedianBackgroundLocationListener } from '../services/medianBridge';

export interface GeolocationState {
  lat: number;
  lng: number;
  accuracy?: number;
  speed?: number | null;
  heading?: number | null;
  timestampMs?: number | null;
  failureCount: number;
  source: 'gps' | 'default';
  loading: boolean;
  error: string | null;
}

export interface RequestLocationResult {
  ok: boolean;
  lat: number;
  lng: number;
  accuracy?: number;
  error?: string;
}

export function useGeolocation(watch = false) {
  const [geo, setGeo] = useState<GeolocationState>({
    lat: DEFAULT_CITY_CENTER.lat,
    lng: DEFAULT_CITY_CENTER.lng,
    speed: null,
    heading: null,
    timestampMs: null,
    failureCount: 0,
    source: 'default',
    loading: false,
    error: null,
  });

  const requestLocation = useCallback((): Promise<RequestLocationResult> => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      const error =
        'Localização indisponível neste navegador. Verifique a permissão de localização do aparelho.';
      setGeo((prev) => ({
        ...prev,
        source: 'default',
        loading: false,
        failureCount: prev.failureCount + 1,
        error,
      }));
      return Promise.resolve({
        ok: false,
        lat: DEFAULT_CITY_CENTER.lat,
        lng: DEFAULT_CITY_CENTER.lng,
        error,
      });
    }

    setGeo((prev) => ({ ...prev, loading: true, error: null }));

    return new Promise<RequestLocationResult>((resolve) => {
      let settled = false;
      let bestPosition: GeolocationPosition | null = null;
      let watchId: number | null = null;
      let refineTimer: number | null = null;

      const cleanup = () => {
        if (watchId !== null) {
          navigator.geolocation.clearWatch(watchId);
          watchId = null;
        }
        if (refineTimer !== null) {
          window.clearTimeout(refineTimer);
          refineTimer = null;
        }
      };

      const finishWithPosition = (position: GeolocationPosition) => {
        if (settled) return;
        settled = true;
        cleanup();
        const lat = Number(position.coords.latitude.toFixed(6));
        const lng = Number(position.coords.longitude.toFixed(6));
        const accuracy = Math.round(position.coords.accuracy || 0);
        setGeo((prev) => ({
          lat,
          lng,
          accuracy,
          speed: typeof position.coords.speed === 'number' ? position.coords.speed : null,
          heading: typeof position.coords.heading === 'number' ? position.coords.heading : null,
          timestampMs: position.timestamp || Date.now(),
          failureCount: prev.failureCount,
          source: 'gps',
          loading: false,
          error: null,
        }));
        resolve({ ok: true, lat, lng, accuracy });
      };

      const finishWithError = (err?: GeolocationPositionError) => {
        if (settled) return;
        if (bestPosition) {
          finishWithPosition(bestPosition);
          return;
        }
        settled = true;
        cleanup();
        const error =
          err?.code === 1
            ? 'Permissão de localização negada. Ative a localização nas configurações do aparelho.'
            : 'Não foi possível obter sua localização agora. Verifique se a localização do aparelho está ativada.';
        setGeo((prev) => ({
          ...prev,
          loading: false,
          failureCount: prev.failureCount + 1,
          error,
        }));
        resolve({
          ok: false,
          lat: DEFAULT_CITY_CENTER.lat,
          lng: DEFAULT_CITY_CENTER.lng,
          error,
        });
      };

      // Use watchPosition with high accuracy and maximumAge: 0 so mobile devices
      // don't return a stale cell-tower fix; settle immediately once accuracy <= 50m
      // or after 4s with the most accurate reading received.
      watchId = navigator.geolocation.watchPosition(
        (position) => {
          const acc = position.coords.accuracy ?? 9999;
          if (!bestPosition || acc < (bestPosition.coords.accuracy ?? 9999)) {
            bestPosition = position;
            setGeo((prev) => ({
              lat: Number(position.coords.latitude.toFixed(6)),
              lng: Number(position.coords.longitude.toFixed(6)),
              accuracy: Math.round(acc),
              speed: typeof position.coords.speed === 'number' ? position.coords.speed : null,
              heading: typeof position.coords.heading === 'number' ? position.coords.heading : null,
              timestampMs: position.timestamp || Date.now(),
              failureCount: prev.failureCount,
              source: 'gps',
              loading: acc > 50,
              error: null,
            }));
          }

          if (acc <= 50) {
            finishWithPosition(position);
          } else if (refineTimer === null) {
            refineTimer = window.setTimeout(() => {
              if (bestPosition) {
                finishWithPosition(bestPosition);
              }
            }, 4000);
          }
        },
        (err) => {
          finishWithError(err);
        },
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
      );

      // Absolute safety timeout so UI never hangs
      window.setTimeout(() => {
        if (!settled) {
          if (bestPosition) {
            finishWithPosition(bestPosition);
          } else {
            finishWithError();
          }
        }
      }, 15500);
    });
  }, []);

  useEffect(() => {
    if (!watch || typeof navigator === 'undefined' || !navigator.geolocation) return;
    const watchId = navigator.geolocation.watchPosition(
      (position) => {
        setGeo((prev) => ({
          lat: Number(position.coords.latitude.toFixed(6)),
          lng: Number(position.coords.longitude.toFixed(6)),
          accuracy: Math.round(position.coords.accuracy || 0),
          speed: typeof position.coords.speed === 'number' ? position.coords.speed : null,
          heading: typeof position.coords.heading === 'number' ? position.coords.heading : null,
          timestampMs: position.timestamp || Date.now(),
          failureCount: prev.failureCount,
          source: 'gps',
          loading: false,
          error: null,
        }));
      },
      (err) => {
        setGeo((prev) => ({
          ...prev,
          failureCount: prev.failureCount + 1,
          error:
            err?.code === 1
              ? 'Permissão de localização negada pelo dispositivo.'
              : 'Aguardando atualização da localização.',
        }));
      },
      { enableHighAccuracy: true, maximumAge: 8000, timeout: 15000 }
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [watch]);

  useEffect(() => {
    if (!watch) return;
    return registerMedianBackgroundLocationListener((coord) => {
      setGeo((prev) => ({
        lat: coord.lat,
        lng: coord.lng,
        accuracy: coord.accuracy ?? prev.accuracy,
        speed: coord.speed ?? prev.speed,
        heading: coord.heading ?? prev.heading,
        timestampMs: coord.timestampMs,
        failureCount: prev.failureCount,
        source: 'gps',
        loading: false,
        error: null,
      }));
    });
  }, [watch]);

  return { ...geo, requestLocation };
}
