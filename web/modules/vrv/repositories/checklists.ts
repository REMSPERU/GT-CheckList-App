import { getSupabaseClient } from '@/lib/supabase-browser';

export function systemSchedules(propertyId: string, signal: AbortSignal) {
  return getSupabaseClient()
    .rpc('gema_vrf_schedule_scope', { p: propertyId })
    .abortSignal(signal);
}

export function systemCompliance(
  site: string,
  response: string,
  signal: AbortSignal,
) {
  return getSupabaseClient()
    .rpc('gema_vrf_compliance_entry', {
      p_property: site,
      p_response: response,
    })
    .abortSignal(signal);
}

export function systemResponses(ids: string[], signal: AbortSignal) {
  return getSupabaseClient()
    .from('checklist_response')
    .select(
      'id,equipo_id,items:respuestas_json->respuestas,note:respuestas_json->resumen->>comentario_operatividad',
    )
    .in('id', ids)
    .abortSignal(signal);
}

export function systemChecklist(p: string, n: number, cmd: object) {
  return getSupabaseClient().rpc('gema_vrf_checklist', {
    p,
    n,
    cmd,
  });
}
