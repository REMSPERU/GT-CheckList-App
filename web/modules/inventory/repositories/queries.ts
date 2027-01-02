import { getSupabaseClient } from '@/lib/supabase-browser';

export function childAssets(id: string, signal: AbortSignal) {
  return getSupabaseClient()
    .from('equipos')
    .select(
      'id,id_property,codigo,id_equipamento,checklist_excluded_question_ids,estatus,equipamentos(nombre)',
    )
    .eq('checklist_parent_id', id)
    .order('codigo')
    .abortSignal(signal);
}

export function applicableSchedules(
  property: string,
  types: string[],
  date: string,
  signal: AbortSignal,
) {
  return getSupabaseClient()
    .from('checklist_schedules')
    .select(
      'id,equipo_id,equipamento_id,frequency,window_start,window_end,work_days,occurrences_per_day',
    )
    .eq('property_id', property)
    .in('equipamento_id', types)
    .eq('is_active', true)
    .or('start_date.is.null,start_date.lte.' + date)
    .or('end_date.is.null,end_date.gte.' + date)
    .order('start_date', { ascending: false, nullsFirst: false })
    .abortSignal(signal);
}

export function scheduleOverrides(ids: string[], signal: AbortSignal) {
  return getSupabaseClient()
    .from('current_checklist_schedule_overrides')
    .select('schedule_id,equipo_id,frequency,window_start,window_end,work_days')
    .in('equipo_id', ids)
    .abortSignal(signal);
}

export function assetPage(
  property: string,
  type: string,
  start: number,
  size: number,
  signal: AbortSignal,
) {
  return getSupabaseClient()
    .from('equipos')
    .select(
      'id,codigo,ubicacion,detalle_ubicacion,estatus',
      start === 0 ? { count: 'exact' } : {},
    )
    .eq('id_property', property)
    .eq('id_equipamento', type)
    .order('codigo')
    .order('id')
    .range(start, start + size - 1)
    .abortSignal(signal);
}

export function existingAssetDetails(
  typeId: string,
  id: string,
  propertyId: string,
) {
  return getSupabaseClient()
    .from('equipos')
    .select('equipment_detail,estatus')
    .eq('id', id)
    .eq('id_property', propertyId)
    .eq('id_equipamento', typeId)
    .single();
}

export function hvacBrands() {
  return getSupabaseClient()
    .rpc('gema_hvac_brands')
    .abortSignal(AbortSignal.timeout(15000));
}

export function qrAssets(subset: string[], signal: AbortSignal) {
  return getSupabaseClient()
    .from('equipos')
    .select(
      'id,codigo,estatus,ubicacion,detalle_ubicacion,equipamentos(nombre),properties!id_property!inner(name,is_active)',
    )
    .in('id', subset)
    .eq('properties.is_active', true)
    .order('codigo')
    .abortSignal(signal);
}
