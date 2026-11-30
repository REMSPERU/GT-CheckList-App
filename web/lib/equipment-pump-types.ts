export const PUMP_TYPES = ['Bomba de agua', 'Desagüe', 'Sumidero'] as const;

export type PumpType = (typeof PUMP_TYPES)[number];

export function usesPumpTypes(abbreviation: string | null | undefined) {
  return [
    'BA',
    'BELEC',
    'BOMBA_ELECTRICA',
    'BOMBA_ELECTRICA_PTAG',
    'BDS',
    'BDESG',
    'BOMBA_DESAGUE_SUMIDERO',
  ].includes(abbreviation?.trim().toUpperCase() ?? '');
}

export function isPumpType(value: unknown): value is PumpType {
  return PUMP_TYPES.some(type => type === value);
}

export function getEquipmentDetailType(
  detail: unknown,
  abbreviation?: string | null,
): string {
  if (!detail || typeof detail !== 'object' || Array.isArray(detail)) return '';
  const { tipo, tipo_bomba } = detail as Record<string, unknown>;
  if (usesPumpTypes(abbreviation)) return isPumpType(tipo) ? tipo : '';
  for (const value of [tipo, tipo_bomba]) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

export function setPumpType(
  detail: Record<string, unknown>,
  pumpType: PumpType,
) {
  const originalType = detail.tipo;
  if (
    typeof originalType === 'string' &&
    originalType.trim() &&
    !isPumpType(originalType)
  ) {
    const previousDetail = detail.detalle_tipo_bomba;
    const notes =
      typeof previousDetail === 'string' ? previousDetail.trim() : '';
    return {
      ...detail,
      tipo: pumpType,
      detalle_tipo_bomba: [notes, originalType.trim()]
        .filter(Boolean)
        .join(' · '),
    };
  }
  return { ...detail, tipo: pumpType };
}
