'use client';
import { LoadingPanel } from '@/components/ui/request-status';
import { useCallback } from 'react';
import { useChecklistReport } from '@/hooks/use-checklist-report';
import type { useAdminChecklist } from '@/hooks/admin/use-admin-checklist';
import { getSupabaseClient } from '@/lib/supabase-browser';
import { RepeatReview } from './repeat-review';
import {
  type RepeatSignal,
  responseSearchTerm,
} from '@/services/admin/checklist.service';
import { ResponseTimeline, type TimelineData } from './response-timeline';
import r from './property-responses.module.css';

export function PortfolioActivity({
  checklist,
  back,
}: {
  back: string;
  checklist: ReturnType<typeof useAdminChecklist>;
}) {
  const {
    fromDay,
    toDay,
    submittedDay,
    submittedHour,
    responseScope,
    selectedBuildingName,
    responseSearch,
    responseReviewStatus,
    selectActivity,
  } = checklist;
  const request = useCallback(
    async (signal: AbortSignal) => {
      const { data, error } = await getSupabaseClient()
        .rpc('checklist_response_activity', {
          p_from: fromDay || null,
          p_to: toDay || null,
          p_repeats: true,
          p_hour: submittedHour,
          p_day: submittedDay || null,
          p_building: selectedBuildingName || null,
          p_types: responseScope.equipamentoId
            ? [responseScope.equipamentoId]
            : (responseScope.equipmentTypeIds ?? null),
          p_review:
            responseReviewStatus === 'all' ? null : responseReviewStatus,
          p_search: responseSearchTerm(responseSearch) || null,
        })
        .abortSignal(signal);
      if (error || !data) throw error ?? new Error('Sin datos');
      return data as TimelineData & { repeats: RepeatSignal[] };
    },
    [
      fromDay,
      toDay,
      submittedDay,
      submittedHour,
      responseScope,
      selectedBuildingName,
      responseReviewStatus,
      responseSearch,
    ],
  );
  const { state, refresh } = useChecklistReport(request, false);
  if (state?.error)
    return (
      <p className={r.failure}>
        Actividad no disponible. <button onClick={refresh}>Reintentar</button>
        {submittedDay && (
          <button onClick={() => selectActivity('', null)}>
            Volver a días
          </button>
        )}
      </p>
    );
  if (!state?.report) return <LoadingPanel variant="chart">Cargando actividad…</LoadingPanel>;
  return (
    <>
      <ResponseTimeline
        data={state.report}
        day={submittedDay}
        hour={submittedHour}
        anchor={toDay}
        selectDay={day => selectActivity(day, null)}
        selectHour={hour => selectActivity(submittedDay, hour)}
      />
      <RepeatReview
        key={back}
        property=""
        rows={state.report.repeats ?? []}
        back={back}
      />
    </>
  );
}
