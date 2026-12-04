import { useEffect, useMemo, useState } from 'react';

import { getSupabaseClient } from '@/lib/supabase-browser';
import {
  getAdminChecklistSchedule,
  getAdminChecklistScheduleProgress,
  getAdminChecklistTemplateAvailability,
} from '@/services/admin/checklist.service';
import type { AdminChecklistScheduleProgress } from '@/types/admin';

const REQUEST_TIMEOUT_MS = 12_000;

type ReadState<T> =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; value: T };

export interface ChecklistScheduleScope {
  rule: ReadState<Awaited<ReturnType<typeof getAdminChecklistSchedule>>>;
  template: ReadState<
    Awaited<ReturnType<typeof getAdminChecklistTemplateAvailability>>
  >;
  progress: ReadState<AdminChecklistScheduleProgress> | null;
}

const LOADING_SCOPE: ChecklistScheduleScope = {
  rule: { status: 'loading' },
  template: { status: 'loading' },
  progress: null,
};

function toReadState<T>(result: PromiseSettledResult<T>): ReadState<T> {
  return result.status === 'fulfilled'
    ? { status: 'ready', value: result.value }
    : { status: 'error' };
}

export function useChecklistScheduleScope(
  propertyId: string,
  equipamentoId: string,
) {
  const [attempt, setAttempt] = useState(0);
  const request = useMemo(
    () =>
      propertyId && equipamentoId
        ? { propertyId, equipamentoId, attempt }
        : null,
    [propertyId, equipamentoId, attempt],
  );
  const [result, setResult] = useState<{
    request: NonNullable<typeof request>;
    scope: ChecklistScheduleScope;
  } | null>(null);

  useEffect(() => {
    if (!request) return;
    const { propertyId, equipamentoId } = request;
    const controller = new AbortController();
    let active = true;
    let timeout = window.setTimeout(
      () => controller.abort(),
      REQUEST_TIMEOUT_MS,
    );
    const update = (scope: ChecklistScheduleScope) => {
      if (active) setResult({ request, scope });
    };

    void (async () => {
      try {
        const supabase = getSupabaseClient();
        const { signal } = controller;
        const [ruleResult, templateResult] = await Promise.allSettled([
          getAdminChecklistSchedule(
            supabase,
            propertyId,
            equipamentoId,
            signal,
          ),
          getAdminChecklistTemplateAvailability(
            supabase,
            propertyId,
            equipamentoId,
            signal,
          ),
        ]);
        if (!active) return;

        const rule = toReadState(ruleResult);
        const template = toReadState(templateResult);
        const scope = { rule, template, progress: null };
        if (
          rule.status !== 'ready' ||
          !rule.value ||
          template.status !== 'ready' ||
          template.value.kind === 'missing'
        ) {
          update(scope);
          return;
        }

        update({ ...scope, progress: { status: 'loading' } });
        window.clearTimeout(timeout);
        timeout = window.setTimeout(
          () => controller.abort(),
          REQUEST_TIMEOUT_MS,
        );
        const schedule = rule.value;
        try {
          const progress = await getAdminChecklistScheduleProgress(
            supabase,
            {
              propertyId,
              equipamentoId,
              frequency: schedule.frequency,
              startDate: schedule.start_date,
              endDate: schedule.end_date,
              executionRangeDays: schedule.execution_range_days,
              occurrencesPerDay: schedule.occurrences_per_day,
            },
            signal,
          );
          update({ ...scope, progress: { status: 'ready', value: progress } });
        } catch {
          update({ ...scope, progress: { status: 'error' } });
        }
      } catch {
        update({
          rule: { status: 'error' },
          template: { status: 'error' },
          progress: null,
        });
      } finally {
        window.clearTimeout(timeout);
      }
    })();

    return () => {
      active = false;
      controller.abort();
      window.clearTimeout(timeout);
    };
  }, [request]);

  return {
    scheduleScope: request
      ? result?.request === request
        ? result.scope
        : LOADING_SCOPE
      : null,
    retryScheduleScope: () => setAttempt(value => value + 1),
  };
}
