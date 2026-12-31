// Same rule as gema_internal.retired. A scheduled retirement is still active.
export function isRetiredAsset(status: string | null | undefined) {
  const key = status?.trim().toUpperCase();
  return key === 'INACTIVO' || key === 'DADO DE BAJA';
}
