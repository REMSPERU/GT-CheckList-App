import NetInfo from '@react-native-community/netinfo';

import { supabase } from '@/lib/supabase';
import {
  dbPromise,
  ensureInitialized,
  withLock,
} from '@/services/db/connection';
import { getLocalAssignedProperties } from '@/services/db/queries';
import { getSession } from '@/services/db/session';

export interface ChecklistReviewResponse {
  id: string;
  equipo_id: string;
  submitted_at: string;
  frequency: string;
  period_start: string;
  answers_json: unknown;
  evidencia_general_fotos: unknown;
}

const PAGE_SIZE = 100;
const ASSETS_PER_QUERY = 40;
const ACCESS_ERROR = 'La sesión o el acceso al inmueble ha cambiado.';

async function requireAssignedSession(buildingId: string, expectedId?: string) {
  const userId = (await getSession())?.user_id;
  if (!userId || (expectedId && expectedId !== userId))
    throw new Error(ACCESS_ERROR);
  const assigned = await getLocalAssignedProperties(userId);
  if (!assigned.some(property => property.id === buildingId))
    throw new Error(ACCESS_ERROR);
  return userId;
}

async function fetchReview(
  buildingId: string,
  equipamentoId: string,
  frequency?: string,
  periodStart?: string,
  equipoId?: string,
) {
  const assetIds: string[] = [];
  let afterAsset: string | undefined;
  do {
    let query = supabase
      .from('equipos')
      .select('id')
      .eq('id_property', buildingId)
      .eq('id_equipamento', equipamentoId)
      .order('id')
      .limit(PAGE_SIZE);
    if (equipoId) query = query.eq('id', equipoId);
    if (afterAsset) query = query.gt('id', afterAsset);
    const { data, error } = await query;
    if (error) throw error;
    for (const row of data ?? []) assetIds.push(row.id);
    afterAsset =
      data?.length === PAGE_SIZE ? data[data.length - 1].id : undefined;
  } while (afterAsset);

  const responses = new Map<string, ChecklistReviewResponse>();
  for (let i = 0; i < assetIds.length; i += ASSETS_PER_QUERY) {
    const ids = assetIds.slice(i, i + ASSETS_PER_QUERY);
    let afterResponse: string | undefined;
    do {
      let query = supabase
        .from('checklist_response')
        .select(
          'id,equipo_id,submitted_at,frequency,period_start,answers_json:respuestas_json,evidencia_general_fotos',
        )
        .eq('equipamento_id', equipamentoId)
        .in('equipo_id', ids)
        .order('id')
        .limit(PAGE_SIZE);
      if (frequency && periodStart)
        query = query
          .eq('frequency', frequency)
          .eq('period_start', periodStart);
      if (afterResponse) query = query.gt('id', afterResponse);
      const { data, error } = await query;
      if (error) throw error;
      for (const row of data ?? []) responses.set(row.id, row);
      afterResponse =
        data?.length === PAGE_SIZE ? data[data.length - 1].id : undefined;
    } while (afterResponse);
  }

  return [...responses.values()];
}

/** Read submitted answers for one period or the history of a single asset. */
export async function loadChecklistReview(
  buildingId: string,
  equipamentoId: string,
  frequency?: string,
  periodStart?: string,
  equipoId?: string,
): Promise<ChecklistReviewResponse[]> {
  if (
    !buildingId ||
    !equipamentoId ||
    (!equipoId && !(frequency && periodStart)) ||
    Boolean(frequency) !== Boolean(periodStart)
  ) {
    throw new Error(
      'Selecciona un período o un activo para consultar sus respuestas.',
    );
  }
  await ensureInitialized();
  const userId = await requireAssignedSession(buildingId);
  const scope = JSON.stringify([
    buildingId,
    equipamentoId,
    frequency,
    periodStart,
    equipoId,
  ]);
  const db = await dbPromise;
  const network = await NetInfo.fetch();

  async function readCache() {
    await requireAssignedSession(buildingId, userId);
    const cached = await withLock(() =>
      db.getAllAsync<{ response_json: string | null }>(
        'SELECT response_json FROM local_checklist_review_cache WHERE user_id = ? AND scope = ?',
        userId,
        scope,
      ),
    );
    if (!cached.length)
      throw new Error(
        'Conéctate para descargar estas respuestas por primera vez.',
      );
    return cached.flatMap(row =>
      row.response_json
        ? [JSON.parse(row.response_json) as ChecklistReviewResponse]
        : [],
    );
  }

  let rows: ChecklistReviewResponse[];
  if (network.isConnected === false || network.isInternetReachable === false) {
    rows = await readCache();
  } else {
    const auth = await supabase.auth.getSession();
    if (auth.error || auth.data.session?.user.id !== userId)
      throw new Error(ACCESS_ERROR);
    try {
      rows = await fetchReview(
        buildingId,
        equipamentoId,
        frequency,
        periodStart,
        equipoId,
      );
    } catch (error) {
      if (
        error instanceof TypeError ||
        /network request failed|failed to fetch|fetch failed/i.test(
          String((error as Error)?.message),
        )
      ) {
        return (await readCache()).sort(byNewest);
      }
      throw error;
    }
    await requireAssignedSession(buildingId, userId);
    if ((await supabase.auth.getSession()).data.session?.user.id !== userId)
      throw new Error(ACCESS_ERROR);
    await withLock(() =>
      db.withTransactionAsync(async () => {
        await db.runAsync(
          'DELETE FROM local_checklist_review_cache WHERE user_id = ? AND scope = ?',
          userId,
          scope,
        );
        // An empty scope has been synchronized; distinguish it from an unseen one.
        if (!rows.length) {
          await db.runAsync(
            "INSERT INTO local_checklist_review_cache VALUES (?, ?, '', NULL)",
            userId,
            scope,
          );
        }
        for (const row of rows) {
          await db.runAsync(
            'INSERT INTO local_checklist_review_cache VALUES (?, ?, ?, ?)',
            userId,
            scope,
            row.id,
            JSON.stringify(row),
          );
        }
      }),
    );
  }
  return rows.sort(byNewest);
}

function byNewest(a: ChecklistReviewResponse, b: ChecklistReviewResponse) {
  return (
    Date.parse(b.submitted_at) - Date.parse(a.submitted_at) ||
    a.id.localeCompare(b.id)
  );
}
