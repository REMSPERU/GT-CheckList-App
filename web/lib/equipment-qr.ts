// Keep existing labels readable until all field devices have the dual reader.
export const permanentQrEnabled =
  process.env.NEXT_PUBLIC_PERMANENT_EQUIPMENT_QR === 'true' ||
  (process.env.NODE_ENV === 'development' &&
    process.env.NEXT_PUBLIC_PERMANENT_EQUIPMENT_QR === undefined);

export function equipmentQr(id: string, code: string) {
  return permanentQrEnabled ? 'GEMA-' + id.replaceAll('-', '').toUpperCase() : code;
}
