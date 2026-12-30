export const PROPERTY_CHECKLIST_SECTIONS = [
  { id: 'resumen', label: 'Resumen' },
  { id: 'cierres', label: 'Historial de cierres' },
  { id: 'historial', label: 'Respuestas' },
  { id: 'programaciones', label: 'Programaciones' },
  { id: 'extraordinarios', label: 'Inspecciones extraordinarias' },
] as const;

export const CHECKLIST_SETTINGS = [
  { id: 'plantillas', label: 'Plantillas' },
  { id: 'excepciones', label: 'Excepciones' },
  { id: 'entornos', label: 'Cuartos técnicos' },
] as const;

export type PropertyChecklistSection =
  | 'cumplimiento'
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
  section: PropertyChecklistSection = 'resumen',
  options?: Record<string, string>,
) {
  const params = new URLSearchParams({ tab: 'checklists' });
  if (section !== 'resumen') params.set('checklistSection', section);
  for (const [key, value] of Object.entries(options ?? {})) {
    if (key !== 'tab' && key !== 'checklistSection') params.set(key, value);
  }
  return `/admin/inmuebles/${propertyId}?${params}`;
}

export function propertyChecklistResponseHref(
  propertyId: string,
  responseId: string,
  returnTo: string,
) {
  return `/admin/inmuebles/${propertyId}/checklists/${responseId}?returnTo=${encodeURIComponent(returnTo)}`;
}

export function systemReportHref(
  site: string,
  num: number,
  date: string,
  response?: string,
) {
  return propertyChecklistHref(site, 'resumen', {
    range: 'day',
    cutoff: date.slice(0, 10),
    sistema: String(num),
    ...(response ? { registro: response } : {}),
  });
}
export function reportTargetHref(
  item: { root_id: string; vrf?: { num: number; removed: boolean } | null },
  site: string,
  returnTo: string,
) {
  if (!item.vrf) return reportAssetHref(item.root_id, returnTo);
  return vrfInventoryHref(site, item.vrf);
}
export function vrfInventoryHref(
  site: string,
  system: { num: number; removed: boolean },
) {
  if (system.removed) return null;
  return (
    '/admin/equipos/sistemas?propertyId=' +
    encodeURIComponent(site) +
    '&sistema=' +
    system.num
  );
}

export function reportAssetHref(assetId: string, returnTo: string) {
  return (
    '/admin/equipos/' + assetId + '?returnTo=' + encodeURIComponent(returnTo)
  );
}

/** Keep detail links scoped to the originating checklist view and property. */
export function checklistReturnSection(
  href: string | null,
  propertyId?: string | null,
) {
  if (!href || href.includes('#')) return null;
  const match = href.match(/^\/admin\/inmuebles\/([\da-f-]{36})\?(.+)$/i);
  if (!match || (propertyId && match[1] !== propertyId)) return null;
  const params = new URLSearchParams(match[2]);
  if (params.get('tab') !== 'checklists') return null;
  const section = params.get('checklistSection');
  if (
    section === 'cumplimiento' ||
    section === 'cierres' ||
    section === 'extraordinarios' ||
    section === 'historial'
  )
    return section;
  if (section && section !== 'resumen') return null;
  return params.has('checklistPage') ? 'historial' : 'resumen';
}

/** Only accept report routes for the current asset's property or the global report. */
export function assetReportReturn(
  returnTo: string | null,
  propertyId?: string | null,
) {
  if (!returnTo || returnTo.includes('#')) return null;
  if (propertyId && returnTo === operationHref(propertyId))
    return { href: returnTo, label: 'Volver a Operatividad' };
  if (returnTo.split('?')[0] === '/admin/checklist/cumplimiento')
    return { href: returnTo, label: 'Volver a Cumplimiento' };
  if (!propertyId) return null;
  const section = checklistReturnSection(returnTo, propertyId);
  if (section === 'resumen' || section === 'cumplimiento') {
    return {
      href: returnTo,
      label:
        section === 'resumen' ? 'Volver al resumen' : 'Volver a Cumplimiento',
    };
  }
  return null;
}
