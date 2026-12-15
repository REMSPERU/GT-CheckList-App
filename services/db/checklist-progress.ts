import { supabase } from '@/lib/supabase';
import { dbPromise, withLock } from './connection';

/** Replace progress only after every page visible to this account has arrived. */
export async function syncChecklistProgress(viewer: string) {
  const rows: {
    client_submission_id: string;
    equipo_id: string;
    frequency: string;
    period_start: string;
  }[] = [];
  let cursor: string | null = null;
  for (;;) {
    let query = supabase
      .from('checklist_response')
      .select('client_submission_id,equipo_id,frequency,period_start')
      .order('client_submission_id')
      .limit(500);
    if (cursor) query = query.gt('client_submission_id', cursor);
    const { data, error } = await query;
    if (error) throw error;
    if (!data) throw new Error('Faltan datos del avance de checklists.');
    if (!data.length) break;
    rows.push(...data);
    cursor = data[data.length - 1].client_submission_id;
  }

  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();
  if (error || session?.user.id !== viewer)
    throw new Error('La sesión cambió.');

  await withLock(async () => {
    const db = await dbPromise;
    await db.withTransactionAsync(async () => {
      await db.runAsync(
        'DELETE FROM checklist_remote_progress WHERE viewer = ?',
        viewer,
      );
      for (let offset = 0; offset < rows.length; offset += 100) {
        const batch = rows.slice(offset, offset + 100);
        const values = batch.map(() => '(?, ?, ?, ?, ?)').join(',');
        await db.runAsync(
          `INSERT INTO checklist_remote_progress
           (viewer, client_submission_id, equipo_id, frequency, period_start) VALUES ${values}`,
          batch.flatMap(row => [
            viewer,
            row.client_submission_id,
            row.equipo_id,
            row.frequency,
            row.period_start,
          ]),
        );
      }
      // Retain the payload and photos; a withdrawn answer no longer occupies a slot.
      await db.runAsync(
        `UPDATE offline_checklist_responses SET status = 'withdrawn'
         WHERE user_created = ? AND frequency <> 'ENTORNO' AND status = 'synced' AND NOT EXISTS (
           SELECT 1 FROM checklist_remote_progress r
           WHERE r.viewer = ? AND r.client_submission_id = offline_checklist_responses.client_submission_id
         )`,
        [viewer, viewer],
      );
    });
  });
}
