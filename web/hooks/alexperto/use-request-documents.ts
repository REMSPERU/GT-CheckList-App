import { useDocuments } from './use-documents';
import type { AlexpertoRequestDocument } from '@/types/alexperto';

function preferredDocumentId(documents: AlexpertoRequestDocument[]) {
  return (
    documents.find(
      document =>
        document.typeName
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase() === 'informes tecnicos',
    )?.id ??
    documents[0]?.id ??
    null
  );
}

export function useRequestDocuments(requestId: string | null) {
  return useDocuments<AlexpertoRequestDocument>(
    requestId
      ? '/api/alexperto/solicitudes/' +
          encodeURIComponent(requestId) +
          '/documentos'
      : null,
    preferredDocumentId,
    () => '',
  );
}
