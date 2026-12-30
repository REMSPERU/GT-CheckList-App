'use client';
import { useEffect, useMemo, useState } from 'react';
import { getSupabaseClient } from '@/lib/supabase-browser';
import type {
  ScheduleChanges,
  ScheduleHistory,
  ScheduleRevision,
} from '@/lib/checklist-schedule-override';
import type { AdminChecklistScheduleRow } from '@/types/admin';

async function loadHistory(ids: string[], signal: AbortSignal) {
  const result: ScheduleHistory = new Map();
  const db = getSupabaseClient();
  for (let offset = 0; offset < ids.length; offset += 60) {
    for (let start = 0; ; start += 500) {
      const { data, error } = await db
        .from('checklist_schedule_overrides')
        .select(
          'id,schedule_id,equipo_id,frequency,window_start,window_end,work_days,frequency_anchor,effective_from,updated_at',
        )
        .in('schedule_id', ids.slice(offset, offset + 60))
        .order('effective_from', { ascending: false })
        .order('updated_at', { ascending: false })
        .order('id', { ascending: false })
        .range(start, start + 499)
        .abortSignal(signal)
        .returns<ScheduleRevision[]>();
      if (error) throw error;
      for (const row of data) {
        const schedule =
          result.get(row.schedule_id) ?? new Map<string, ScheduleRevision[]>();
        const revisions = schedule.get(row.equipo_id) ?? [];
        revisions.push(row);
        schedule.set(row.equipo_id, revisions);
        result.set(row.schedule_id, schedule);
      }
      if (data.length < 500) break;
    }
  }
  return result;
}

export async function saveScheduleOverride(
  scheduleId: string,
  assetId: string,
  expectedId: string | null,
  changes: ScheduleChanges,
  system?: number,
) {
  const { error } = await getSupabaseClient().rpc(
    system ? 'save_vrf_schedule_override' : 'save_checklist_schedule_override',
    {
      ...(system ? { p_num: system } : {}),
      p_schedule_id: scheduleId,
      p_equipo_id: assetId,
      p_expected_id: expectedId,
      p_frequency: changes.frequency,
      p_window_start: changes.window_start,
      p_window_end: changes.window_end,
      p_work_days: changes.work_days,
    },
  );
  if (error)
    throw new Error(
      system
        ? error.code === '40001'
          ? 'El sistema o su horario cambió. Vuelve a abrir la programación.'
          : 'No se pudo guardar el horario del sistema.'
        : error.code === '40001'
          ? 'La programación cambió. Cierra y vuelve a abrir el activo para revisarla.'
          : 'No se pudo guardar el horario del activo. Inténtalo de nuevo.',
    );
}

export function useScheduleOverrides(rules: AdminChecklistScheduleRow[]) {
  const [attempt, retry] = useState(0);
  const ids = rules
    .map(r => r.id)
    .sort()
    .join(',');
  const request = useMemo(() => ({ ids, attempt }), [ids, attempt]);
  const [result, setResult] = useState<{
    request: typeof request;
    history: ScheduleHistory | null;
  }>();
  useEffect(() => {
    const c = new AbortController();
    loadHistory(request.ids ? request.ids.split(',') : [], c.signal).then(
      history => {
        if (!c.signal.aborted) setResult({ request, history });
      },
      () => {
        if (!c.signal.aborted) setResult({ request, history: null });
      },
    );
    return () => c.abort();
  }, [request]);
  return {
    history: result?.request === request ? result.history : undefined,
    refresh: () => retry(n => n + 1),
  };
}
