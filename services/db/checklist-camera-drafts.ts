import { dbPromise, ensureInitialized, withLock } from './connection';
import type {
  ChecklistQuestionAnswer,
  PreguntaEquipamento,
} from '@/types/checklist';

export interface CameraDraft {
  operationalStatus: 'operativo' | 'inoperativo' | 'stand_by';
  operationalComment: string;
  standbyVerified?: boolean;
  answers: Record<string, ChecklistQuestionAnswer>;
  generalPhotoUris: string[];
  target?: string;
}
function signature(questions: PreguntaEquipamento[]) {
  return JSON.stringify(
    questions.map(q => [q.id, q.template_id, q.pregunta, q.ponderado]),
  );
}

// Never persist QR proof or location. Each new visit needs its own scan.
export async function storeCameraDraft(
  scope: string,
  questions: PreguntaEquipamento[],
  draft: CameraDraft,
) {
  await ensureInitialized();
  const snapshot = JSON.stringify({ signature: signature(questions), draft });
  return withLock(async () => {
    const db = await dbPromise;
    await db.runAsync(
      'DELETE FROM checklist_camera_drafts WHERE updated_at < ?',
      Date.now() - 86400000,
    );
    // Android exposes only the most recent pending photo, across accounts and forms.
    if (draft.target) {
      await db.runAsync(
        `UPDATE checklist_camera_drafts SET snapshot=json_remove(snapshot,'$.draft.target')
         WHERE scope<>? AND json_extract(snapshot,'$.draft.target') IS NOT NULL`,
        scope,
      );
    }
    await db.runAsync(
      'INSERT OR REPLACE INTO checklist_camera_drafts(scope,snapshot,updated_at) VALUES (?,?,?)',
      scope,
      snapshot,
      Date.now(),
    );
  });
}

export async function readCameraDraft(
  scope: string,
  questions: PreguntaEquipamento[],
) {
  await ensureInitialized();
  const row = await withLock(async () =>
    (await dbPromise).getFirstAsync<{ snapshot: string }>(
      'SELECT snapshot FROM checklist_camera_drafts WHERE scope=? AND updated_at>=?',
      scope,
      Date.now() - 86400000,
    ),
  );
  if (!row) return null;
  const result = JSON.parse(row.snapshot) as {
    signature: string;
    draft: CameraDraft;
  };
  if (result.signature !== signature(questions)) return null;
  return result.draft;
}
