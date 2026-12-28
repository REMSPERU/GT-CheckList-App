import { getSupabaseClient } from '@/lib/supabase-browser';

interface TechnicianOption {
  id: string;
  email: string;
  first_name: string | null;
  last_name: string | null;
}

interface AssignmentRow {
  id: string;
  technician_id: string;
  asset_id: string;
  reason: string;
  start_date: string;
  end_date: string;
  asset: { codigo: string; id_property: string } | null;
  technician: Pick<
    TechnicianOption,
    'email' | 'first_name' | 'last_name'
  > | null;
  response: { id: string } | null;
}

export async function getAssignments(
  propertyId: string | { start: string; end: string; signal: AbortSignal },
  offset = 0,
  size = 25,
) {
  let query = getSupabaseClient()
    .from('extraordinary_checklist_assignments')
    .select(
      `
      id,reason,start_date,end_date,technician_id,asset_id,
      asset:equipos!inner(codigo,id_property),
      technician:users!extraordinary_checklist_assignments_technician_id_fkey(email,first_name,last_name),
      response:checklist_response(id)
    `,
    );
  query = query.is('cancelled_by_retirement', null);
  if (typeof propertyId === 'string')
    query = query.eq('asset.id_property', propertyId);
  else
    query = query
      .lte('start_date', propertyId.end)
      .gte('end_date', propertyId.start)
      .abortSignal(propertyId.signal);
  const { data, error } = await query
    .order('created_at', { ascending: false })
    .order('id')
    .range(offset, offset + size - 1)
    .returns<AssignmentRow[]>();
  if (error) throw new Error(error.message);
  return data;
}

export async function inspectionTechnicians(propertyId: string) {
  const supabase = getSupabaseClient();

  const { data, error } = await supabase
    .from('user_properties')
    .select('user_id,expires_at')
    .eq('property_id', propertyId);
  if (error) throw new Error(error.message);
  const ids = data
    .filter(row => !row.expires_at || Date.parse(row.expires_at) > Date.now())
    .map(row => row.user_id);
  if (!ids.length) return [];
  const result = await supabase
    .from('users')
    .select('id,email,first_name,last_name')
    .in('id', ids)
    .eq('role', 'TECNICO')
    .eq('is_active', true)
    .order('first_name')
    .returns<TechnicianOption[]>();
  if (result.error) throw new Error(result.error.message);

  return result.data;
}
