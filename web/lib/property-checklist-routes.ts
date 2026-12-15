export const PROPERTY_CHECKLIST_SECTIONS = [
  { id: 'historial', label: 'Historial' },
  { id: 'cumplimiento', label: 'Cumplimiento' },
  { id: 'programaciones', label: 'Programaciones' },
  { id: 'extraordinarios', label: 'Extraordinarios' },
] as const;

export const CHECKLIST_SETTINGS = [
  { id: 'plantillas', label: 'Plantillas' },
  { id: 'excepciones', label: 'Excepciones' },
  { id: 'entornos', label: 'Entornos' },
] as const;

export type PropertyChecklistSection =
  | (typeof PROPERTY_CHECKLIST_SECTIONS)[number]['id']
  | (typeof CHECKLIST_SETTINGS)[number]['id'];

export function operationHref(
  propertyId: string,
  section: 'resumen' | 'ponderaciones' | 'respaldo' = 'resumen',
) {
  const params = new URLSearchParams({ tab: 'operatividad' });
  if (section !== 'resumen') params.set('section', section);
  return '/admin/inmuebles/' + propertyId + '?' + params.toString();
}

export function propertyChecklistHref(
  propertyId: string,
  section: PropertyChecklistSection = 'historial',
  options?: Record<string, string>,
) {
  const params = new URLSearchParams({ tab: 'checklists', ...options });
  if (section !== 'historial') params.set('checklistSection', section);
  return `/admin/inmuebles/${propertyId}?${params}`;
}

export function propertyChecklistResponseHref(
  propertyId: string,
  responseId: string,
  returnTo: string,
) {
  return `/admin/inmuebles/${propertyId}/checklists/${responseId}?returnTo=${encodeURIComponent(returnTo)}`;
}

export function reportAssetHref(assetId: string, returnTo: string) {
  return (
    '/admin/equipos/' + assetId + '?returnTo=' + encodeURIComponent(returnTo)
  );
}

/** Only accept report routes for the current asset's property or the global report. */
export function assetReportReturn(
  returnTo: string | null,
  propertyId?: string | null,
) {
  if (!returnTo || returnTo.includes('#')) return null;
  if (propertyId && returnTo === operationHref(propertyId))
    return { href: returnTo, label: 'Volver a Operatividad' };
  const [pathname, query] = returnTo.split('?', 2);
  const params = new URLSearchParams(query);
  if (
    pathname === '/admin/checklist/cumplimiento' ||
    (propertyId &&
      pathname === '/admin/inmuebles/' + propertyId &&
      params.get('tab') === 'checklists' &&
      params.get('checklistSection') === 'cumplimiento')
  )
    return { href: returnTo, label: 'Volver a Cumplimiento' };
  return null;
}
