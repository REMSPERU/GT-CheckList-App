import type { SupabaseClient } from '@supabase/supabase-js';

import type { ChecklistLocationEvidence } from '../../../types/checklist-verification';

/** Reads visit evidence under the signed-in superadmin's database policy. */
export async function getChecklistResponseLocations(
  supabase: SupabaseClient,
  submissionIds: string[],
): Promise<Map<string, ChecklistLocationEvidence>> {
  const locations = new Map<string, ChecklistLocationEvidence>();
  if (!submissionIds.length) return locations;

  const { data, error } = await supabase
    .from('checklist_response_locations')
    .select('client_submission_id,location')
    .in('client_submission_id', submissionIds)
    .not('location', 'is', null);
  if (error) throw error;

  for (const row of data ?? []) {
    locations.set(row.client_submission_id, row.location);
  }
  return locations;
}
