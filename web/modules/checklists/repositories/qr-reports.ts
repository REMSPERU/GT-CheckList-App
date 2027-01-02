import { getSupabaseClient } from '@/lib/supabase-browser';

export function openQrReports() {
  return getSupabaseClient()
    .from('checklist_qr_reports')
    .select('id,reported_at,equipos(codigo,properties(name))')
    .eq('resolved', false)
    .order('reported_at', { ascending: false })
    .limit(50);
}

export function resolveQrReport(id: string) {
  return getSupabaseClient()
    .from('checklist_qr_reports')
    .update({ resolved: true })
    .eq('id', id)
    .select('id')
    .single();
}
