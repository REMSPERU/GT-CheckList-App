'use client';
import { earliestChecklistDate, shiftDay } from '@/lib/checklist-period';
import { ReportPeriodControls } from './report-period-controls';

export type ComplianceRange = {
  range: 'day' | '7' | '15' | '30' | 'custom';
  from: string;
  cutoff: string;
};
export function CompliancePeriodControls({
  from,
  to,
  today,
  maxDays,
  onChange,
}: {
  from: string;
  to: string;
  today: string;
  maxDays: number;
  onChange: (params: ComplianceRange) => void;
}) {
  return (
    <ReportPeriodControls
      from={from}
      to={to}
      min={earliestChecklistDate}
      max={today}
      maxDays={maxDays}
      onRange={(from, cutoff) => onChange({ from, cutoff, range: 'custom' })}
      shortcutsLabel="Período de cumplimiento"
      shortcuts={(['day', '7', '15', '30'] as const).map(range => (
        <button
          type="button"
          key={range}
          aria-pressed={
            to === today &&
            from === shiftDay(today, range === 'day' ? 0 : 1 - Number(range))
          }
          onClick={() =>
            onChange({
              cutoff: '',
              from: '',
              range,
            })
          }>
          {range === 'day' ? 'Hoy' : range + ' días'}
        </button>
      ))}
    />
  );
}
