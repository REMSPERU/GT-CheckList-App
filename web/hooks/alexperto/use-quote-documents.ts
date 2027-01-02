import type { AlexpertoQuoteDocument } from '@/types/alexperto';
import { useDocuments } from './use-documents';

export function useQuoteDocuments(quoteId: string | null) {
  return useDocuments<AlexpertoQuoteDocument>(
    quoteId
      ? '/api/alexperto/cotizaciones/' +
          encodeURIComponent(quoteId) +
          '/documentos'
      : null,
    items => items[0]?.id ?? null,
    item => '?source=' + encodeURIComponent(item.source ?? ''),
  );
}
