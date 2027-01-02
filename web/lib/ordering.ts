import { compareAssetLocation } from './ubicacion';

const collator = new Intl.Collator('es-PE', {
  numeric: true,
  sensitivity: 'base',
});
export const compare = collator.compare;

export function compareText(a: string, b: string, order: string) {
  return order === 'za' ? compare(b, a) : compare(a, b);
}

// Los valores sin evaluación siempre van al final, incluso al invertir el orden.
export function compareNumber(
  a: number | null | undefined,
  b: number | null | undefined,
  ascending: boolean,
) {
  if (a == null || b == null) return Number(a == null) - Number(b == null);
  return ascending ? a - b : b - a;
}

type LocationRow = Parameters<typeof compareAssetLocation>[0];
export function compareUnit(a: LocationRow, b: LocationRow, order: string) {
  if (order === 'place' || order === 'placeDesc')
    return compareAssetLocation(a, b, order === 'placeDesc');
  if (!a.codigo || !b.codigo) return Number(!a.codigo) - Number(!b.codigo);
  return compareText(a.codigo, b.codigo, order);
}
