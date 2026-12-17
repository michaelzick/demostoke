import { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from 'react';

const CACHE_TTL_MS = 300_000; // The browser may reuse a recent fix when explicitly asked.

export interface GeolocationState {
  latitude: number | null;
  longitude: number | null;
  error: string | null;
  loading: boolean;
  permissionDenied: boolean;
  permissionState: 'idle' | 'loading' | 'granted' | 'denied';
}

interface GeolocationContextValue extends GeolocationState {
  requestLocation: () => void;
}

const GeolocationContext = createContext<GeolocationContextValue | null>(null);

export const GeolocationProvider = ({ children }: { children: ReactNode }) => {
  const [state, setState] = useState<GeolocationState>({
    latitude: null,
    longitude: null,
    error: null,
    loading: false,
    permissionDenied: false,
    permissionState: 'idle',
  });

  useEffect(() => {
    // Discard coordinates persisted by older versions, even if still fresh.
    try {
      localStorage.removeItem('userLocation');
    } catch {
      // Storage can be unavailable in private browsing.
    }
  }, []);

  const requestLocation = useCallback(() => {
    if (typeof window === 'undefined' || !navigator.geolocation) {
      setState(prev => ({
        ...prev,
        error: 'Geolocation is not supported by this browser',
        loading: false,
        permissionState: 'denied',
        permissionDenied: true,
      }));
      return;
    }

    setState(prev => ({ ...prev, loading: true, error: null, permissionState: 'loading' }));

    navigator.geolocation.getCurrentPosition(
      (position) => {
        const { latitude, longitude } = position.coords;
        setState({
          latitude,
          longitude,
          error: null,
          loading: false,
          permissionDenied: false,
          permissionState: 'granted',
        });
      },
      (error) => {
        let errorMessage = 'Unable to retrieve location';
        let permissionDenied = false;

        switch (error.code) {
          case error.PERMISSION_DENIED:
            errorMessage = 'Location access denied';
            permissionDenied = true;
            break;
          case error.POSITION_UNAVAILABLE:
            errorMessage = 'Location unavailable';
            break;
          case error.TIMEOUT:
            errorMessage = 'Location timeout';
            break;
        }

        setState({
          latitude: null,
          longitude: null,
          error: errorMessage,
          loading: false,
          permissionDenied,
          // Treat any geolocation failure (denied, position unavailable, timeout)
          // as a resolved 'denied' decision so callers gating on it can fall
          // back. permissionDenied stays accurate for the underlying reason.
          permissionState: 'denied',
        });
      },
      {
        enableHighAccuracy: false,
        timeout: 10000,
        maximumAge: CACHE_TTL_MS,
      }
    );
  }, []);

  return (
    <GeolocationContext.Provider value={{ ...state, requestLocation }}>
      {children}
    </GeolocationContext.Provider>
  );
};

export const useGeolocationContext = (): GeolocationContextValue => {
  const ctx = useContext(GeolocationContext);
  if (!ctx) throw new Error('useGeolocationContext must be used within GeolocationProvider');
  return ctx;
};
