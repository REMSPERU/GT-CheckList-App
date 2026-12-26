import type { AdminChecklistScheduleRow as Rule } from '@/types/admin';

export interface ScheduleChanges {
  frequency: Rule['frequency'] | null;
  window_start: string | null;
  window_end: string | null;
  work_days: number[] | null;
}

export interface ScheduleRevision extends ScheduleChanges {
  id: string;
  schedule_id: string;
  equipo_id: string;
  frequency_anchor: string | null;
  effective_from: string;
  updated_at: string;
}

export type ScheduleHistory = Map<string, Map<string, ScheduleRevision[]>>;
export const cycleLength = {
  DIARIA: 1,
  INTERDIARIA: 2,
  SEMANAL: 7,
  QUINCENAL: 15,
  MENSUAL: 31,
};
export function hasChanges(
  change: ScheduleChanges | undefined,
): change is ScheduleChanges {
  return !!(
    change?.frequency ||
    change?.window_start ||
    change?.work_days?.length
  );
}

/** Las filas vienen ordenadas de la más reciente a la más antigua. Una restauración también es una revisión. */
export function revisionAt(
  history: ScheduleHistory,
  scheduleId: string,
  targetId: string,
  day: string,
) {
  return history
    .get(scheduleId)
    ?.get(targetId)
    ?.find(r => r.effective_from <= day);
}

export function effectiveRule(base: Rule, revision?: ScheduleRevision): Rule {
  if (!hasChanges(revision)) return base;
  const anchor = revision.frequency && revision.frequency_anchor;
  return {
    ...base,
    frequency: revision.frequency ?? base.frequency,
    execution_range_days: revision.frequency
      ? cycleLength[revision.frequency]
      : base.execution_range_days,
    start_date:
      anchor && base.start_date && anchor > base.start_date
        ? anchor
        : base.start_date,
    window_start: revision.window_start ?? base.window_start,
    window_end: revision.window_end ?? base.window_end,
    work_days: revision.work_days ?? base.work_days,
  };
}
