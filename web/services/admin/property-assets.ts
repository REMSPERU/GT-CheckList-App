import { isRetiredAsset } from '@/lib/asset-status';
import type { SupabaseClient } from '@supabase/supabase-js';

export interface DBEquipo {
  checklist_parent_id: string | null;
  id: string;
  id_equipamento: string | null;
  codigo: string | null;
  ubicacion: string | null;
  detalle_ubicacion: string | null;
  inventory_kind?: string | null;
  equipment_detail?: Record<string, unknown> | null;
  estatus: string | null;
}

export async function fetchAllPropertyEquipos(
  supabase: SupabaseClient,
  propertyId: string,
  signal?: AbortSignal,
  typeId?: string | string[],
): Promise<DBEquipo[]> {
  const allEquipos: DBEquipo[] = [];
  let cursor: string | undefined;
  const pageSize = 1000;

  while (true) {
    const table = supabase.from('equipos');
    const selection = typeId
      ? table.select(
          'id, id_equipamento, codigo, ubicacion, detalle_ubicacion, estatus, checklist_parent_id, equipment_detail',
        )
      : table.select(
          'id, id_equipamento, codigo, ubicacion, detalle_ubicacion, estatus, checklist_parent_id, inventory_kind:equipment_detail->>tipo',
        );
    const query = selection
      .eq('id_property', propertyId)
      .order('id')
      .limit(pageSize);

    if (typeId) {
      if (Array.isArray(typeId)) query.in('id_equipamento', typeId);
      else query.eq('id_equipamento', typeId);
      query.is('checklist_parent_id', null);
    }
    if (cursor) query.gt('id', cursor);
    if (signal) query.abortSignal(signal);
    const { data, error } = await query;
    if (error) throw error;

    if (!data || data.length === 0) {
      break;
    }

    const rows: DBEquipo[] = data;
    allEquipos.push(...rows.filter(row => !isRetiredAsset(row.estatus)));
    // Advance by the raw page even when it contains only retired assets.
    if (rows.length < pageSize) break;
    cursor = rows[rows.length - 1].id;
  }

  return allEquipos;
}
