import { getSupabaseClient } from '@/lib/supabase-browser';
import type { Room, Equipment, Catalog } from '../domain/rooms';
import type { WeightedQuestion } from '../domain/questions';
export async function loadCatalog(propertyId: string): Promise<Catalog> {
  const db = getSupabaseClient();
  const [rooms, templates] = await Promise.all([
    db
      .from('checklist_rooms')
      .select('*')
      .is('archived_at', null)
      .eq('property_id', propertyId)
      .order('name'),
    db
      .from('checklist_room_templates')
      .select('*')
      .order('system_name')
      .order('title')
      .order('edition', { ascending: false }),
  ]);
  if (rooms.error || templates.error) throw rooms.error || templates.error;
  const groups = new Map<string, string>();
  for (let start = 0; ; start += 500) {
    const { data, error } = await db
      .from('operability_inventory')
      .select('asset_id,group_name')
      .eq('property_id', propertyId)
      .order('asset_id')
      .range(start, start + 499);
    if (error) throw error;
    for (const asset of data) groups.set(asset.asset_id, asset.group_name);
    if (data.length < 500) break;
  }
  const assets: Equipment[] = [];
  for (let start = 0; ; start += 500) {
    const { data, error } = await db
      .from('equipos')
      .select('id,codigo,ubicacion,id_equipamento')
      .eq('id_property', propertyId)
      .is('checklist_parent_id', null)
      .or('estatus.is.null,estatus.neq.INACTIVO')
      .order('codigo')
      .order('id')
      .range(start, start + 499);
    if (error) throw error;
    assets.push(...data.filter(row => row.codigo?.trim()));
    if (data.length < 500) break;
  }
  return { rooms: rooms.data, templates: templates.data, assets, groups };
}

export function saveRoom(
  propertyId: string,
  room: Room,
  questions: WeightedQuestion[],
) {
  return getSupabaseClient().rpc('save_checklist_room', {
    p_id: room.id || null,
    p_property: propertyId,
    p_name: room.name,
    p_system: room.system_id,
    p_assets: room.asset_ids,
    p_source: room.source_key,
    p_questions: questions,
    p_edition: room.edition,
    p_frequency: room.frequency,
    p_active: room.active,
    p_version: room.version,
  });
}
