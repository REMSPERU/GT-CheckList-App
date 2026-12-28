import { getSupabaseClient } from '@/lib/supabase-browser';
import { listAdminEquipmentProperties } from '@/services/admin/properties.service';
import { listAdminEquipmentTypes } from '@/services/admin/equipment-types.service';
import { withLocation, type Group } from './catalog';
import type { Asset } from './types';

const clean = (value: unknown) => String(value ?? '').trim() || null;

/** Solo el cliente autenticado y los inmuebles autorizados por can_read_property. */
export async function assignedAssets(signal: AbortSignal) {
  const db = getSupabaseClient();
  const [sites, types] = await Promise.all([
    listAdminEquipmentProperties(db),
    listAdminEquipmentTypes(db),
  ]);
  const names = new Map(sites.map(s => [s.id, s.name]));
  const kinds = new Map(types.map(t => [t.id, t]));
  const assets = new Map<string, Asset>();
  const ids = [...names.keys()];
  for (let i = 0; i < ids.length; i += 50) {
    const batch = ids.slice(i, i + 50);
    let cursor = '';
    while (true) {
      signal.throwIfAborted();
      let query = db
        .from('equipos')
        .select(
          'id,id_property,id_equipamento,codigo,estatus,ubicacion,detalle_ubicacion,brand:equipment_detail->>marca,model:equipment_detail->>modelo,floor:equipment_detail->>piso,detail:equipment_detail->>ubicacion',
        )
        .in('id_property', batch)
        .order('id')
        .limit(500);
      if (cursor) query = query.gt('id', cursor);
      const { data, error } = await query.abortSignal(signal);
      if (error) throw error;
      if (!data.length) break;
      for (const row of data) {
        const site = names.get(row.id_property);
        if (!site) continue;
        const kind = kinds.get(row.id_equipamento);
        assets.set(
          row.id,
          withLocation({
            id: row.id,
            site,
            siteId: row.id_property,
            code: clean(row.codigo) || 'Sin código',
            type: kind?.nombre || 'Sin tipo',
            cat: kind?.systemName || 'Sin categoría',
            brand: clean(row.brand),
            model: clean(row.model),
            floor: clean(row.ubicacion) || clean(row.floor),
            detail: clean(row.detalle_ubicacion) || clean(row.detail),
            state: ['INACTIVO', 'DADO DE BAJA'].includes(
              clean(row.estatus)?.toUpperCase() ?? '',
            )
              ? 'Inactivos'
              : 'Vigentes',
            loc: '',
            parent: null,
            parentId: null,
            events: null,
            version: null,
            pending: 0,
            extra: 0,
          }),
        );
      }
      cursor = data[data.length - 1].id;
      if (data.length < 500) break;
    }
  }
  return [...assets.values()].sort((a, b) =>
    a.code.localeCompare(b.code, 'es', { numeric: true }),
  );
}

const fold = (text: string) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Agrupa únicamente filas ya autorizadas, sin consultar el catálogo global. */
export function assignedSummary(
  rows: Asset[],
  state: string,
  q = '',
  missing: string[] = [],
) {
  const groups = new Map<string, Group>();
  const term = fold(q.trim());
  for (const a of rows) {
    if (
      a.state !== state ||
      (missing.includes('Sin ubicación') && a.loc) ||
      (missing.includes('Sin marca') && a.brand) ||
      (missing.includes('Sin modelo') && a.model)
    )
      continue;
    if (
      term &&
      !fold(
        [a.code, a.site, a.type, a.cat, a.brand, a.model, a.loc].join(' '),
      ).includes(term)
    )
      continue;
    const key = JSON.stringify([a.siteId, a.cat, a.type]);
    const group: Group = groups.get(key) ?? {
      siteId: a.siteId,
      site: a.site,
      cat: a.cat,
      type: a.type,
      kind: null,
      count: 0,
      assigned: [],
    };
    group.assigned?.push(a);
    group.count++;
    groups.set(key, group);
  }
  return { groups: [...groups.values()], records: [] as Asset[], actor: '' };
}
