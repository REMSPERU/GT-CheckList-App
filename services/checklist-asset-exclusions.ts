import NetInfo from '@react-native-community/netinfo';
import { supabase } from '@/lib/supabase';
import { dbPromise, ensureInitialized } from './db/connection';

/** Use the snapshot downloaded with the asset for the entire inspection. */
export async function getAssetChecklistExclusions(assetId: string) {
  await ensureInitialized();
  const db = await dbPromise;
  const row = await db.getFirstAsync<{
    checklist_excluded_question_ids: string | null;
  }>('SELECT checklist_excluded_question_ids FROM local_equipos WHERE id = ?', [
    assetId,
  ]);
  if (row?.checklist_excluded_question_ids) {
    return new Set<string>(JSON.parse(row.checklist_excluded_question_ids));
  }

  const network = await NetInfo.fetch();
  if (network.isConnected === false || network.isInternetReachable === false) {
    // Inventories downloaded before exceptions existed retain their old snapshot.
    return new Set<string>();
  }
  const { data, error } = await supabase
    .from('equipos')
    .select('checklist_excluded_question_ids')
    .eq('id', assetId)
    .single();
  if (error) throw error;
  return new Set<string>(data.checklist_excluded_question_ids);
}
