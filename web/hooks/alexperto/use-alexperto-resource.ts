import { useEffect, useState } from 'react';
import { fetchWithAuth } from '@/services/auth/auth.service';

interface Resource<T> {
  url: string;
  data?: T;
  error?: string;
}

/** Una respuesta tardía nunca se muestra en la ficha del siguiente registro. */
export function useAlexpertoResource<T>(url: string | null, message: string) {
  const [result, setResult] = useState<Resource<T> | null>(null);
  const current = result?.url === url ? result : null;
  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function read(key: string) {
      try {
        const response = await fetchWithAuth(key, { signal });
        if (!response.ok) throw new Error(message);
        const data: T = await response.json();
        if (!signal.aborted) setResult({ url: key, data });
      } catch (error) {
        if (!signal.aborted)
          setResult({
            url: key,
            error: error instanceof Error ? error.message : message,
          });
      }
    }
    void read(url);
    return () => controller.abort();
  }, [url, message]);
  return {
    data: current?.data,
    error: current?.error ?? null,
    isLoading: Boolean(url && !current),
  };
}
