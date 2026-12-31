'use client';

import { useCallback } from 'react';
import { useChecklistReport } from '@/hooks/use-checklist-report';
import type { ChecklistPeriod } from '@/lib/checklist-period';
import { getSupabaseClient } from '@/lib/supabase-browser';
import {
  CompliancePeriodControls,
  type ComplianceRange,
} from './compliance-period-controls';
import { ClosurePicker } from './closure-picker';
import s from './checklist-overview.module.css';

const date = new Intl.DateTimeFormat('es-PE', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

function DayPicker({
  propertyId,
  selected,
  today,
  change,
}: {
  propertyId: string;
  selected: string;
  today: string;
  change: (day: string) => void;
}) {
  // The history range only sets the return position. Always browse all
  // saved closures, even if there are gaps between dates.
  const request = useCallback(
    async (signal: AbortSignal) => {
      const { data, error } = await getSupabaseClient()
        .rpc('get_property_checklist_closure_dates', { p_property: propertyId })
        .abortSignal(signal);
      if (error || !Array.isArray(data))
        throw error ?? new Error('No se pudieron consultar los cierres');
      return data
        .map((row: { day: string }) => row.day)
        .filter(day => day < today);
    },
    [propertyId, today],
  );
  const { state, refresh } = useChecklistReport(request, 'global');
  const days = state?.report;
  if (!days && state?.error)
    return (
      <button type="button" onClick={refresh}>
        Reintentar carga de cierres
      </button>
    );
  if (!days || !days.length)
    return selected === today ? (
      <time className={s.live} dateTime={today}>
        Hoy · {date.format(Date.parse(today))}
      </time>
    ) : (
      <time className={s.period} dateTime={selected}>
        {date.format(Date.parse(selected))}
      </time>
    );
  return (
    <ClosurePicker
      days={days}
      selected={selected}
      today={today}
      onChange={change}
      label="Cierres de cumplimiento"
    />
  );
}

export function ChecklistPeriodPicker({
  propertyId,
  period,
  today,
  change,
  onRange,
}: {
  propertyId: string;
  period: ChecklistPeriod;
  today: string;
  change: (day: string) => void;
  onRange: (params: ComplianceRange) => void;
}) {
  const { from, to } = period;
  return (
    <>
      <div className={s.dateBar}>
        <h2>Cumplimiento</h2>
        {from === to ? (
          <DayPicker
            propertyId={propertyId}
            selected={to}
            today={today}
            change={change}
          />
        ) : (
          to !== today && (
            <button type="button" onClick={() => change(to)}>
              Ver solo el {date.format(Date.parse(to))}
            </button>
          )
        )}
      </div>
      <CompliancePeriodControls
        from={from}
        to={to}
        today={today}
        maxDays={366}
        onChange={onRange}
      />
    </>
  );
}
