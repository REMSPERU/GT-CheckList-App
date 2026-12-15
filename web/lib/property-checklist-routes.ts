export const PROPERTY_CHECKLIST_SECTIONS = [
  { id: 'historial', label: 'Historial' },
  { id: 'cumplimiento', label: 'Cumplimiento' },
  { id: 'plantillas', label: 'Plantillas' },
  { id: 'excepciones', label: 'Excepciones' },
  { id: 'entornos', label: 'Entornos' },
  { id: 'ponderaciones', label: 'Ponderaciones' },
  { id: 'programaciones', label: 'Programaciones' },
  { id: 'extraordinarios', label: 'Extraordinarios' },
] as const;

export type PropertyChecklistSection =
  (typeof PROPERTY_CHECKLIST_SECTIONS)[number]['id'];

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
