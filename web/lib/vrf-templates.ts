export const vrfKinds = ['condensador', 'evaporador_interior'] as const;
export type VrfKind = (typeof vrfKinds)[number];
export const vrfLabels = {
  condensador: 'Condensadores',
  evaporador_interior: 'Evaporadores',
};
export function vrfKind(detail: unknown) {
  const kind =
    detail && typeof detail === 'object' && 'tipo' in detail
      ? detail.tipo
      : null;
  return vrfKinds.find(k => k === kind);
}
