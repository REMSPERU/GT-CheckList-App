import { dbPromise, ensureInitialized, withLock } from './connection';
import { supabase } from '@/lib/supabase';

export async function queueQrReport(userId: string, equipmentId: string) {
  if (!userId || !equipmentId) throw new Error('Falta el usuario o el activo.');
  await ensureInitialized();
  await withLock(async () => {
    const db = await dbPromise;
    await db.runAsync(
      'INSERT OR IGNORE INTO pending_qr_reports (id,reporter,asset,reported_at) VALUES (lower(hex(randomblob(16))),?,?,?)',
      userId,
      equipmentId,
      new Date().toISOString(),
    );
  });
}

export async function syncQrReports() {
  await ensureInitialized();
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) return;
  const db = await dbPromise;
  const reports = await withLock(() =>
    db.getAllAsync<{ id: string; asset: string; reported_at: string }>(
      'SELECT id,asset,reported_at FROM pending_qr_reports WHERE reporter=? ORDER BY reported_at',
      session.user.id,
    ),
  );
  for (const report of reports) {
    const { error } = await supabase.from('checklist_qr_reports').upsert(
      {
        id: report.id,
        asset_id: report.asset,
        reported_by: session.user.id,
        reported_at: report.reported_at,
      },
      { ignoreDuplicates: true, onConflict: 'id' },
    );
    if (error) {
      console.warn('[QR] Reporte pendiente:', error.code);
      continue;
    }
    await withLock(() =>
      db.runAsync('DELETE FROM pending_qr_reports WHERE id=?', report.id),
    );
  }
}
