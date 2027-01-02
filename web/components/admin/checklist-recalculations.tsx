'use client';

import { RequestStatus } from '@/components/ui/request-status';
import { useCallback } from 'react';
import { useChecklistReport } from '@/hooks/use-checklist-report';
import { checklistCompletion } from '@/lib/checklist-overview';
import type { ClosureChange } from '@/lib/hvac-services';
import { getSupabaseClient } from '@/lib/supabase-browser';
import { getPropertyChecklistRevisions } from '@/services/admin/checklist-compliance.service';
import { ClosureChanges } from './operation-history';

export default function ChecklistRecalculations({
  propertyId,
  day,
  returnTo,
  versions,
  inline = false,
}: {
  propertyId: string;
  day: string;
  returnTo: string;
  versions?: import('@/services/admin/checklist-compliance.service').ChecklistDay['versions'];
  inline?: boolean;
}) {
  const request = useCallback(
    (signal: AbortSignal) =>
      getPropertyChecklistRevisions(
        getSupabaseClient(),
        propertyId,
        day,
        signal,
      ),
    [propertyId, day],
  );
  const { state, refresh } = useChecklistReport(request, false);
  if (state?.error)
    return (
      <p role="alert">
        No se pudieron cargar los recálculos.{' '}
        <button type="button" onClick={refresh}>
          Reintentar
        </button>
      </p>
    );
  if (!state?.report) return <RequestStatus>Cargando recálculos…</RequestStatus>;

  // The ledger is newest first. Reuse Operatividad's per-upload groups and
  // original-to-current comparison, including anonymous and legacy submissions.
  const changes: ClosureChange[] = [];
  const scores = new Map(versions?.map(v => [v.revision, v]));
  const revisions = versions
    ? state.report
        .filter(row => scores.has(row.revision))
        .map(row => ({ ...row, ...scores.get(row.revision) }))
    : state.report;
  for (let i = revisions.length - 2; i >= 0; i--) {
    const row = revisions[i];
    const correction = row.correction;
    if (!correction) continue;
    changes.push({
      revision: row.revision,
      computed: row.computed,
      percent: checklistCompletion(row),
      correction: {
        ...correction,
        previous: checklistCompletion(revisions[i + 1]),
      },
      technician: row.technician,
      technician_id: correction.technician,
      sync_batch_id: correction.batch,
      asset_id: correction.root_id,
      location: row.location,
      observed: row.observed,
    });
  }
  return (
    <ClosureChanges
      inline={inline}
      propertyId={propertyId}
      day={day}
      checklistReturnTo={returnTo}
      changes={changes}
    />
  );
}
