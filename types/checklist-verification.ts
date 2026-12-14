export type ChecklistLocationStatus = 'within' | 'outside' | 'unconfirmed';

export interface ChecklistLocationEvidence {
  status: ChecklistLocationStatus;
  capturedAt: string | null;
  accuracyM: number | null;
  distanceM: number | null;
  reason:
    | 'permission'
    | 'pending_at_save'
    | 'timeout'
    | 'unavailable'
    | 'missing_coordinates'
    | 'low_accuracy'
    | 'simulated'
    | null;
}

export interface ChecklistVerification {
  qrScannedAt: string;
  qrEquipmentId?: string;
  qrCode?: string;
  location: ChecklistLocationEvidence | null;
}

export const CHECKLIST_LOCATION_LABELS: Record<
  ChecklistLocationStatus,
  string
> = {
  within: 'Ubicación compatible con el inmueble',
  outside: 'Fuera del perímetro · Requiere revisión',
  unconfirmed: 'Ubicación sin confirmar',
};

export const CHECKLIST_LOCATION_REASONS: Record<
  NonNullable<ChecklistLocationEvidence['reason']>,
  string
> = {
  permission: 'Permiso de ubicación no concedido',
  pending_at_save: 'Sin lectura al guardar',
  timeout: 'No llegó una lectura a tiempo',
  unavailable: 'Ubicación no disponible',
  missing_coordinates: 'Faltan coordenadas del inmueble en el inventario',
  low_accuracy: 'Lectura sin precisión suficiente',
  simulated: 'El teléfono indicó que la ubicación era simulada',
};
