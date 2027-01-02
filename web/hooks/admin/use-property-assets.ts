'use client';

import { useEffect, useState } from 'react';
import { getSupabaseClient } from '@/lib/supabase-browser';
import {
  fetchAllPropertyEquipos,
  type DBEquipo,
} from '@/services/admin/property-assets';

export function usePropertyAssets(
  propertyId: string,
  typeId?: string | string[],
) {
  const [inventory, setInventory] = useState<{
    propertyId: string;
    typeId?: string | string[];
    equipos: DBEquipo[];
    error?: string;
  }>();

  useEffect(() => {
    if (!propertyId) return;
    let request: AbortController | undefined;
    async function refresh() {
      request?.abort();
      request = new AbortController();
      const { signal } = request;
      try {
        const equipos = await fetchAllPropertyEquipos(
          getSupabaseClient(),
          propertyId,
          signal,
          typeId,
        );
        if (!signal.aborted) setInventory({ propertyId, typeId, equipos });
      } catch {
        if (!signal.aborted)
          setInventory({
            propertyId,
            typeId,
            equipos: [],
            error: 'No se pudo cargar el inventario del inmueble.',
          });
      }
    }

    // Bajas and reactivations can be processed in another tab.
    function onVisible() {
      if (document.visibilityState === 'visible') void refresh();
    }
    void refresh();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('gema:asset-updated',onVisible);
    return () => {
      request?.abort();
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('gema:asset-updated',onVisible);
    };
  }, [propertyId, typeId]);

  const current =
    inventory?.propertyId === propertyId && inventory?.typeId === typeId
      ? inventory
      : undefined;
  return {
    equipos: current?.equipos ?? [],
    loadingAssets: !current,
    assetError: current?.error,
  };
}
