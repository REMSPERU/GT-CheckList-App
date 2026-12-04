const SCAN_VALIDITY_MS = 5 * 60_000;

interface ScanScope {
  userId: string;
  propertyId: string;
  equipmentId: string;
}

let nextId = 0;
let latestScan: (ScanScope & { id: string; scannedAt: number }) | null = null;

export function rememberChecklistScan(scope: ScanScope) {
  const id = String(++nextId);
  latestScan = { ...scope, id, scannedAt: Date.now() };
  return id;
}

export function takeChecklistScan(id: string | undefined, scope: ScanScope) {
  if (
    !latestScan ||
    latestScan.id !== id ||
    latestScan.userId !== scope.userId ||
    latestScan.propertyId !== scope.propertyId ||
    latestScan.equipmentId !== scope.equipmentId ||
    Date.now() - latestScan.scannedAt > SCAN_VALIDITY_MS
  ) {
    return null;
  }
  const { scannedAt } = latestScan;
  latestScan = null;
  return new Date(scannedAt).toISOString();
}
