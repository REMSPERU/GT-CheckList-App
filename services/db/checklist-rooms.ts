import { supabase } from '@/lib/supabase';
import { dbPromise, ensureInitialized, withLock } from './connection';
import type { ChecklistPropertyTemplate } from '@/types/checklist';

export interface ChecklistRoom {
  id: string;
  property_id: string;
  name: string;
  version: number;
  frequency: 'DIARIA' | 'SEMANAL' | 'MENSUAL';
  asset_ids: string[];
  questions: ChecklistPropertyTemplate['questions'];
  completed: string | null;
}

// All sites use the Lima calendar, even on a phone in a different time zone.
export function roomPeriod(
  frequency: ChecklistRoom['frequency'],
  date = new Date(),
) {
  const day = new Date(date.getTime() - 5 * 3600000);
  if (frequency === 'SEMANAL')
    day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  if (frequency === 'MENSUAL') day.setUTCDate(1);
  return day.toISOString().slice(0, 10);
}

export async function syncRooms(viewer: string) {
  await ensureInitialized();
  const rooms: ChecklistRoom[] = [];
  // Keep reading until an empty page even if PostgREST caps the result below 250.
  for (;;) {
    let query = supabase.rpc('list_checklist_rooms').order('id').limit(250);
    if (rooms.length) query = query.gt('id', rooms[rooms.length - 1].id);
    const { data, error } = await query;
    if (error || !data) throw error ?? new Error('Faltan entornos');
    if (!data.length) break;
    rooms.push(...data);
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
      const active = await db.getFirstAsync<{ user_id: string }>(
        'SELECT user_id FROM app_session ORDER BY last_active DESC LIMIT 1',
      );
      if (active?.user_id !== viewer) throw new Error('La sesión cambió.');
      await db.runAsync(
        'DELETE FROM local_checklist_rooms WHERE viewer=?',
        viewer,
      );
      for (const room of rooms) {
        await db.runAsync(
          'INSERT INTO local_checklist_rooms(viewer,id,property_id,room) VALUES(?,?,?,?)',
          viewer,
          room.id,
          room.property_id,
          JSON.stringify(room),
        );
      }
      // Reopen withdrawn visits on the next full room download. Never discard unsent work.
      await db.runAsync(
        `UPDATE offline_checklist_responses SET status='withdrawn'
         WHERE user_created=? AND frequency='ENTORNO' AND status='synced' AND EXISTS (
          SELECT 1 FROM local_checklist_rooms r WHERE r.viewer=? AND r.id=json_extract(payload_json,'$.room_id')
           AND coalesce(json_extract(r.room,'$.completed'),'') < period_start
         )`,
        viewer,
        viewer,
      );
    });
  });
}

export async function pendingRoom(
  viewer: string,
  building: string,
  equipment: string,
  includeCompleted = false,
) {
  await ensureInitialized();
  return withLock(async () =>
    readRoom(await dbPromise, viewer, building, equipment, includeCompleted),
  );
}

// Also used under the write lock so a just-downloaded assignment cannot be bypassed.
export async function readRoom(
  db: Awaited<typeof dbPromise>,
  viewer: string,
  building: string,
  equipment: string,
  includeCompleted = false,
) {
  const row = await db.getFirstAsync<{ room: string }>(
    `SELECT r.room FROM local_checklist_rooms r
    JOIN local_equipos e ON e.id=? AND e.id_property=r.property_id
    WHERE r.viewer=? AND r.property_id=? AND EXISTS(
      SELECT 1 FROM json_each(r.room,'$.asset_ids') m WHERE m.value=coalesce(e.checklist_parent_id,e.id)
    )`,
    equipment,
    viewer,
    building,
  );
  if (!row) return null;
  const room: ChecklistRoom = JSON.parse(row.room);
  if (includeCompleted) return room;
  const start = roomPeriod(room.frequency);
  if (room.completed === start) return null;
  const saved = await db.getFirstAsync(
    `SELECT 1 FROM offline_checklist_responses
    WHERE user_created=? AND building_id=? AND frequency='ENTORNO' AND period_start=? AND status IN ('pending','syncing','synced','error')
      AND json_extract(payload_json,'$.room_id')=? AND json_extract(payload_json,'$.room_version')=? LIMIT 1`,
    viewer,
    building,
    start,
    room.id,
    room.version,
  );
  return saved ? null : room;
}
