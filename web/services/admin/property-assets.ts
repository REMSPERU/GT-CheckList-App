import type { SupabaseClient } from '@supabase/supabase-js';

export interface DBEquipo {
  checklist_parent_id: string | null;
  id: string;
  id_equipamento: string | null;
  codigo: string | null;
  ubicacion: string | null;
  detalle_ubicacion: string | null;
  estatus: string | null;
}

export async function fetchAllPropertyEquipos(
  supabase: SupabaseClient,
  propertyId: string,
  signal?: AbortSignal,
): Promise<DBEquipo[]> {
  let allEquipos: DBEquipo[] = [];
  let page = 0;
  const pageSize = 1000;

  while (true) {
    const from = page * pageSize;
    const to = from + pageSize - 1;

    const query = supabase
      .from('equipos')
      .select(
        'id, id_equipamento, codigo, ubicacion, detalle_ubicacion, estatus, checklist_parent_id',
      )
      .order('id')
      .eq('id_property', propertyId)
      .range(from, to);

    if (signal) query.abortSignal(signal);
    const { data, error } = await query;
    if (error) throw error;

    if (!data || data.length === 0) {
      break;
    }

    allEquipos = allEquipos.concat(data as DBEquipo[]);

    if (data.length < pageSize) {
      break;
    }

    page++;
  }

  return allEquipos;
}
