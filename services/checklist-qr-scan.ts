interface ScanScope {
  userId: string;
  propertyId: string;
  equipmentId: string;
}

let visit: (ScanScope & { scannedAt: string; entryId: string }) | null = null;

export function rememberChecklistScan(
  scope: ScanScope,
  entryId = scope.equipmentId,
) {
  visit = { ...scope, entryId, scannedAt: new Date().toISOString() };
}

export function getChecklistScan(scope: ScanScope) {
  return visit?.userId === scope.userId &&
    visit.propertyId === scope.propertyId &&
    visit.equipmentId === scope.equipmentId
    ? visit.scannedAt
    : null;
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
    visit = null;
  }
}
