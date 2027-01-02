import { getSupabaseClient } from '@/lib/supabase-browser';
import type { HvacPlan } from '@/lib/hvac-services';

export function weightAssets(
  propertyId: string,
  key: string,
  signal: AbortSignal,
) {
  return getSupabaseClient()
    .from('operability_inventory')
    .select('asset_id,type_name')
    .eq('property_id', propertyId)
    .eq('group_id', key)
    .abortSignal(signal);
}

export function writeRequirements(
  propertyId: string,
  current: number,
  draft: HvacPlan,
) {
  return getSupabaseClient().rpc('set_hvac_requirements', {
    p_property: propertyId,
    p_version: current,
    p_hvac: draft,
  });
}

export function calendarOverrides(propertyId: string) {
  return getSupabaseClient()
    .from('operation_day_overrides')
    .select('work_day,is_working_day')
    .eq('property_id', propertyId)
    .order('work_day', { ascending: false });
}

export function timeline(propertyId: string, from: string, to: string) {
  return getSupabaseClient().rpc('get_operation_timeline', {
    p_property: propertyId,
    p_from: from,
    p_to: to,
  });
}

export function readingEvidence(response: string) {
  return getSupabaseClient()
    .from('checklist_response')
    .select('evidencia_general_fotos,respuestas_json')
    .eq('id', response)
    .maybeSingle();
}

export function operationSettings(propertyId: string) {
  return getSupabaseClient().rpc('get_operation_settings', {
    p_property: propertyId,
  });
}

export function operationReport(
  propertyId: string,
  requestedDay: string | null,
) {
  return getSupabaseClient().rpc('get_operation_report', {
    p_property: propertyId,
    p_day: requestedDay,
  });
}

export function setCalendarOverride(
  propertyId: string,
  row: { work_day: string; is_working_day: boolean },
  remove: boolean,
) {
  const source = getSupabaseClient().from('operation_day_overrides');
  const query = remove
    ? source.delete().eq('property_id', propertyId).eq('work_day', row.work_day)
    : source.upsert(
        { ...row, property_id: propertyId },
        { onConflict: 'property_id,work_day' },
      );
  return query.select('work_day').single();
}
