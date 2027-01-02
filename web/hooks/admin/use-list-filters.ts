import { useState } from 'react';
import { useSearchParams } from 'next/navigation';

// Estas listas se consultan en el cliente. Mezclar con la URL actual conserva
// los demás filtros al escribir y cambiar de selección en el mismo instante.
function updateUrlParams(updates: Record<string, string | null>) {
  const url = new URL(window.location.href);
  for (const [key, value] of Object.entries(updates)) {
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  }
  if (url.href !== window.location.href)
    window.history.replaceState(null, '', url.href);
}

export function useListFilters() {
  const searchParams = useSearchParams();
  const committed = searchParams.get('search') ?? '';
  const [draft, setDraft] = useState({ base: committed, value: committed });
  const search = draft.base === committed ? draft.value : committed;
  if (draft.base !== committed) setDraft({ base: committed, value: committed });

  // Un temporizador que escriba la URL después de pulsar una tarjeta
  // puede cancelar la navegación de Next. Solo se difiere el filtrado de datos.
  function setSearch(value: string) {
    setDraft({ base: committed, value });
    updateUrlParams({ search: value });
  }

  return {
    searchParams,
    updateUrlParams,
    search,
    setSearch,
  };
}
