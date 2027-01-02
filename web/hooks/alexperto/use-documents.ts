import { useState } from 'react';
import { useAlexpertoResource } from './use-alexperto-resource';

export function useDocuments<T extends { id: string }>(
  path: string | null,
  preferred: (documents: T[]) => string | null,
  suffix: (document: T) => string,
) {
  const list = useAlexpertoResource<{ items: T[] }>(
    path,
    'No se pudieron cargar los documentos.',
  );
  const documents = list.data?.items ?? [];
  const [selected, select] = useState<{
    path: string | null;
    id: string | null;
  } | null>(null);
  const selectedDocumentId =
    selected?.path === path ? selected.id : preferred(documents);
  const document = documents.find(item => item.id === selectedDocumentId);
  const preview = useAlexpertoResource<{ url: string }>(
    document && path
      ? path + '/' + encodeURIComponent(document.id) + suffix(document)
      : null,
    'No se pudo cargar la vista previa.',
  );
  return {
    documents,
    selectedDocumentId,
    setSelectedDocumentId: (id: string | null) => select({ path, id }),
    documentUrl: preview.data?.url ?? null,
    isLoading: list.isLoading,
    isLoadingDocument: preview.isLoading,
    error: list.error ?? preview.error,
  };
}
