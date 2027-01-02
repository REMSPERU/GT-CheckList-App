import type { AdminEquipmentDetailRow as Asset } from '@/types/admin';
import { formatUbicacion } from '@/lib/ubicacion';
import { fields, fromAsset } from '@/app/admin/equipos/nuevo/_form/inventory';
import { display } from '@/app/admin/equipos/nuevo/_form/catalog';
type SpecSource = Pick<Asset, 'equipmentAbbreviation' | 'equipment_detail'>;
type Data = Record<string, unknown>;
export const typeOf = (e: SpecSource) =>
  e.equipmentAbbreviation?.toUpperCase() ?? '';
export const detail = (e: SpecSource) => (e.equipment_detail ?? {}) as Data;
export function specs(e: SpecSource) {
  const type = typeOf(e);
  const { values: v } = fromAsset({ equipment_detail: detail(e) }, type, true);
  const result: Record<string, string> = {};
  for (const f of fields(type, v)) {
    if (!v[f.key]) continue;
    const unit = f.unit ? (f.options ? v[f.unit] : f.unit) : '';
    result[f.label] = [
      display(f, v[f.key]),
      f.unit && f.options && !unit ? '· Sin unidad' : unit,
    ]
      .filter(Boolean)
      .join(' ');
  }
  if (detail(e).numero_unidad != null)
    result['N.º de unidad'] = String(detail(e).numero_unidad);
  result['N.º de serie'] = v.serie || String(detail(e).serie ?? '');
  return result;
}
export function identity(e: Asset) {
  return {
    Código: e.codigo ?? '',
    Nivel: formatUbicacion(e.ubicacion),
    'Zona o ambiente': e.detalle_ubicacion ?? '',
  };
}
