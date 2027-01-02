import type { AlexpertoQuoteNote } from '@/types/alexperto';
import { useAlexpertoResource } from './use-alexperto-resource';

export function useQuoteNotes(quoteId: string | null) {
  const { data, isLoading, error } = useAlexpertoResource<{
    notes: AlexpertoQuoteNote[];
  }>(
    quoteId
      ? '/api/alexperto/cotizaciones/' + encodeURIComponent(quoteId) + '/notas'
      : null,
    'No se pudieron cargar las notas de Alexperto.',
  );
  return { notes: data?.notes ?? [], isLoading, error };
}
