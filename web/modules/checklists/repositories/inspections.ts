import { getSupabaseClient } from '@/lib/supabase-browser';
interface InspectionInput {
  asset: { key: string };
  person: { key: string };
  reason: string;
  start: string;
  end: string;
}

export function saveInspection(
  inspectionId: string | null,
  propertyId: string,
  r: InspectionInput,
  remove: boolean,
) {
  return getSupabaseClient().rpc('manage_extraordinary_inspection', {
    p_id: inspectionId,
    p_property: propertyId,
    p_asset: r.asset.key,
    p_technician: r.person.key,
    p_reason: r.reason,
    p_start: r.start,
    p_end: r.end,
    p_delete: remove,
  });
}

export function roomVisits(roomId: string, page: number) {
  return getSupabaseClient()
    .from('checklist_room_visits')
    .select(
      'client_submission_id,submitted_at,room_name,asset_code,duplicate,outdated,answers,photos,author:users(first_name,last_name)',
    )
    .eq('room_id', roomId)
    .order('submitted_at', { ascending: false })
    .order('client_submission_id')
    .range(page * 10, page * 10 + 10);
}
