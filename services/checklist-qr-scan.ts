export class ChecklistScanExpiredError extends Error {
  constructor() {
    super(
      'Vuelve a abrir el checklist y escanea la etiqueta vigente del activo.',
    );
  }
}

export interface ChecklistLabel {
  equipmentId: string;
  code: string;
}

export function getChecklistLabels(
  entryId: string,
  equipment: {
    id: string;
    codigo: string | null;
    matches: number;
    entryCode: string | null;
    entryMatches: number;
  } | null,
): ChecklistLabel[] {
  const labels: ChecklistLabel[] = [];
  if (equipment?.matches === 1 && equipment.codigo?.trim()) {
    labels.push({ equipmentId: equipment.id, code: equipment.codigo.trim() });
  }
  if (
    equipment &&
    entryId !== equipment.id &&
    equipment.entryMatches === 1 &&
    equipment.entryCode?.trim()
  ) {
    labels.push({ equipmentId: entryId, code: equipment.entryCode.trim() });
  }
  return labels;
}

interface ScanScope extends ChecklistLabel {
  userId: string;
  propertyId: string;
}

let visit: (ScanScope & { scannedAt: string; entryId: string }) | null = null;

const scanListeners = new Set<() => void>();

export function subscribeChecklistScan(listener: () => void) {
  scanListeners.add(listener);
  return () => {
    scanListeners.delete(listener);
  };
}

export const getCurrentChecklistScan = () => visit;

export function rememberChecklistScan(
  scope: ScanScope,
  entryId = scope.equipmentId,
) {
  visit = { ...scope, entryId, scannedAt: new Date().toISOString() };
  const scannedAt = visit.scannedAt;
  scanListeners.forEach(listener => listener());
  return scannedAt;
}

export function getChecklistScan(scope: ScanScope) {
  return visit?.userId === scope.userId &&
    visit.propertyId === scope.propertyId &&
    visit.equipmentId === scope.equipmentId &&
    visit.code === scope.code
    ? visit.scannedAt
    : null;
}

/** Keep the parent scan while opening an assigned component from its equipment screen. */
export function openChecklistComponent(
  propertyId: string,
  parentId: string,
  componentId: string,
) {
  if (visit?.propertyId === propertyId && visit.equipmentId === parentId) {
    visit.entryId = componentId;
  }
}

/** Leaving the equipment's screens ends its visit, including on tab switches. */
export function endChecklistVisitOutside(path: string, equipmentId?: string) {
  const assetScreen =
    path === '/checklist/form' ||
    path.startsWith('/qr-equipment/') ||
    (equipmentId !== undefined &&
      (path === `/inventory/${equipmentId}` ||
        path.startsWith(`/inventory/${equipmentId}/`)));
  if (
    !assetScreen ||
    (equipmentId !== visit?.equipmentId && equipmentId !== visit?.entryId)
  ) {
    if (visit) {
      visit = null;
      scanListeners.forEach(listener => listener());
    }
  }
}
