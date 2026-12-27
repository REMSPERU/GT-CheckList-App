import { done, checklistCompletion, total } from '@/lib/checklist-overview';
import type { Counts } from '@/services/admin/checklist-compliance.service';
import { percent } from './property-metrics';
import s from './checklist-overview.module.css';
import op from './operation-views.module.css';

const n = (count: number) => count.toLocaleString('es-PE');
const ratio = (amount: number, count: number) =>
  count ? (100 * amount) / count : 0;

export function CountColumns({ counts }: { counts: Counts }) {
  return (
    <>
      <span>
        {n(done(counts))} de {n(total(counts))}
      </span>
      <span>{n(counts.pending)}</span>
      <span>{n(counts.overdue)}</span>
    </>
  );
}

export function SummaryRing({
  all,
  filter,
  onFilter,
}: {
  all: Counts;
  filter: string;
  onFilter: (status: string) => void;
}) {
  const count = total(all);
  const segments = [
    {
      status: 'on_time',
      label: all.late ? 'A tiempo' : 'Realizados',
      value: all.on_time,
      color: '#5cdbb1',
    },
    ...(all.late
      ? [
          {
            status: 'late',
            label: 'Fuera de plazo',
            value: all.late,
            color: '#8abdfa',
          },
        ]
      : []),
    {
      status: 'pending',
      label: 'Pendientes',
      value: all.pending,
      color: '#ffbc57',
    },
    {
      status: 'overdue',
      label: 'Vencidos',
      value: all.overdue,
      color: '#ff7674',
    },
  ];
  let offset = 0;
  const gradient = segments
    .map(({ value, color }) => {
      const start = offset;
      offset += value;
      return (
        color + ' ' + ratio(start, count) + '% ' + ratio(offset, count) + '%'
      );
    })
    .join(',');
  return (
    <div className={op.stats + ' ' + s.stats}>
      <div
        className={op.ring}
        style={{ background: 'conic-gradient(' + gradient + ')' }}>
        <div>
          <b>{percent(checklistCompletion(all))}</b>
          <span>
            {n(done(all))} de {n(count)}
          </span>
        </div>
      </div>
      <div
        className={op.filters}
        role="group"
        aria-label="Estado de los checklists">
        {segments.map(({ status, label, value, color }) => (
          <button
            key={status}
            type="button"
            disabled={!value && filter !== status}
            aria-pressed={filter === status}
            onClick={() => onFilter(filter === status ? '' : status)}>
            <i aria-hidden style={{ background: color }} />
            <span>{label}</span>
            <strong>{n(value)}</strong>
          </button>
        ))}
      </div>
    </div>
  );
}
