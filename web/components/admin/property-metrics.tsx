import { ChevronDown } from 'lucide-react';
import type { OperationSummary } from '@/lib/operation-breakdown';
import { formatDate } from '@/utils/date';
import type { PropertyHvacOperability } from '@/services/admin/properties.service';

const number = new Intl.NumberFormat('es-PE', { maximumFractionDigits: 2 });
export function percent(value: number | null | undefined) {
  return value == null ? '—' : number.format(value) + ' %';
}

export function impactPercent(loss: number | null) {
  if (loss == null) return '—';
  if (loss === 0) return percent(0);
  return loss < 0.01 ? '< 0.01 %' : '−' + percent(loss);
}

export function PropertyMetrics({
  metrics,
  compact = false,
  groups,
}: {
  metrics?: PropertyHvacOperability;
  compact?: boolean;
  groups?: OperationSummary['groups'];
}) {
  const snapshot = metrics?.snapshot;
  const quality = metrics?.percent;
  const total = metrics?.hvac_assets ?? 0;
  const assessed = metrics?.assessed_assets ?? 0;
  const pending = total - assessed;
  const partial = assessed > 0 && pending > 0;
  const showWeight = !compact && metrics?.basis === 'weight';
  const bars = [
    {
      label: 'Operatividad',
      value: quality,
      color:
        quality != null && quality < 75
          ? quality < 50
            ? 'bg-rose-600'
            : 'bg-amber-500'
          : 'bg-emerald-600',
    },
    {
      label: 'Activos evaluados',
      value: total > 0 ? (100 * assessed) / total : null,
      color: 'bg-sky-600',
    },
  ];

  return (
    <section
      aria-label="Indicadores del inmueble"
      className={
        'w-full rounded-xl border border-slate-200 bg-white text-left shadow-sm ' +
        (compact ? 'px-3 py-3' : 'px-5 py-4')
      }>
      <div
        className={
          compact ? 'grid grid-cols-2 gap-3' : 'grid grid-cols-2 gap-4 sm:gap-6'
        }>
        {bars.map(b => (
          <div key={b.label} className="flex min-w-0 flex-col">
            <span
              className={
                (compact ? 'text-xs' : 'text-sm') +
                ' flex-1 font-semibold leading-snug text-slate-600'
              }>
              {b.label}
            </span>
            <strong
              className={
                (compact ? 'text-xl' : 'text-2xl') +
                ' mt-1 tabular-nums tracking-tight text-emerald-950'
              }>
              {percent(b.value)}
            </strong>
            <div
              aria-hidden
              className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
              <div
                className={'h-full rounded-full ' + b.color}
                style={{
                  width: Math.min(100, Math.max(0, b.value ?? 0)) + '%',
                }}
              />
            </div>
          </div>
        ))}
      </div>
      {total > 0 && (
        <div
          className={
            'mt-3 flex min-h-6 flex-wrap items-center text-xs tabular-nums ' +
            (compact ? 'justify-between gap-1.5' : 'gap-x-3 gap-y-1')
          }>
          {partial ? (
            <span className="rounded-md bg-amber-50 px-1.5 py-1 text-[11px] font-semibold text-amber-900">
              Evaluación parcial
            </span>
          ) : (
            <span className="font-medium text-slate-600">
              {assessed ? 'Evaluación completa' : 'Sin evaluación'}
            </span>
          )}
          <span className="font-semibold text-slate-700">
            {assessed} de {total}
            {!compact && (total === 1 ? ' activo' : ' activos')}
          </span>
        </div>
      )}
      {showWeight &&
        metrics.coverage != null &&
        (groups?.length ? (
          <WeightDetails groups={groups} coverage={metrics.coverage} />
        ) : (
          <p className="mt-2 text-sm text-slate-600">
            Peso evaluado{' '}
            <strong className="text-emerald-950">
              {percent(metrics.coverage)}
            </strong>{' '}
            del inmueble
          </p>
        ))}
      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
        {pending > 0 && (
          <span>
            {pending} {pending === 1 ? 'pendiente' : 'pendientes'}
          </span>
        )}
        {snapshot?.day ? (
          <span>
            {pending > 0 && '· '}Cierre del {formatDate(snapshot.day)}
          </span>
        ) : (
          !total && <span>Pendiente del primer cierre</span>
        )}
        {snapshot?.pending && (
          <span className="font-semibold text-amber-900">Cierre pendiente</span>
        )}
        {!compact &&
          snapshot &&
          snapshot.revision > 1 &&
          !snapshot.correction && (
            <span className="rounded-md bg-amber-50 px-2 py-1 font-semibold text-amber-900">
              Recalculado
            </span>
          )}
      </div>
    </section>
  );
}

export function WeightDetails({
  groups,
  coverage,
}: {
  groups: OperationSummary['groups'];
  coverage: number;
}) {
  const rows = groups
    .filter(g => g.totalWeight > 0)
    .sort(
      (a, b) =>
        b.weight - a.weight ||
        b.totalWeight - a.totalWeight ||
        a.name.localeCompare(b.name, 'es'),
    );
  const total = rows.reduce((sum, g) => sum + g.totalWeight, 0);
  const pending = Math.max(0, total - coverage);
  const multipleSystems = new Set(rows.map(g => g.system)).size > 1;
  const weightText = (weight: number) =>
    weight > 0 && weight < 0.005 ? '< 0.01 %' : percent(weight);
  return (
    <details className="group mt-3 border-t border-slate-200 text-sm text-slate-700 tabular-nums">
      <summary className="flex cursor-pointer list-none items-center gap-2 py-3 font-semibold text-emerald-900 hover:underline focus-visible:outline-emerald-700 [&::-webkit-details-marker]:hidden">
        Peso evaluado
        <strong className="ml-auto text-emerald-950">
          {percent(coverage)}
        </strong>
        <ChevronDown
          size={16}
          aria-hidden
          className="-rotate-90 group-open:rotate-0"
        />
      </summary>
      <div className="mb-3">
        <div
          aria-hidden="true"
          className="h-1.5 overflow-hidden rounded-full bg-slate-200">
          <div
            className="h-full bg-emerald-700"
            style={{ width: Math.min(100, coverage) + '%' }}
          />
        </div>
        <div className="mt-1 text-right text-xs text-slate-600">
          {percent(pending)} pendiente
        </div>
        <p className="mt-2 text-slate-600">
          Se suma el peso de los equipos con resultado, incluidos los
          inoperativos.
        </p>
      </div>
      <table className="w-full table-fixed text-right text-xs sm:text-sm">
        <thead className="border-y border-slate-200 text-slate-600">
          <tr>
            <th scope="col" className="w-1/2 py-2 text-left font-medium">
              Categoría
            </th>
            <th scope="col" className="font-medium">
              Peso total
            </th>
            <th scope="col" className="font-medium">
              Evaluado
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map(g => (
            <tr key={g.key}>
              <th
                scope="row"
                className="py-2 pr-2 text-left font-semibold break-words">
                {g.name}
                {multipleSystems && g.system && (
                  <span className="block text-xs font-normal text-slate-500">
                    {g.system}
                  </span>
                )}
                <span className="block text-xs font-normal text-slate-600">
                  {g.assessed} de {g.total}{' '}
                  {g.total === 1 ? 'equipo' : 'equipos'}
                </span>
              </th>
              <td>{weightText(g.totalWeight)}</td>
              <td
                className={
                  g.weight ? 'font-semibold text-emerald-900' : 'text-slate-500'
                }>
                {weightText(g.weight)}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot className="border-t border-slate-200 font-semibold">
          <tr>
            <th scope="row" className="py-2 text-left">
              Inmueble
            </th>
            <td>{percent(total)}</td>
            <td className="text-emerald-900">{percent(coverage)}</td>
          </tr>
        </tfoot>
      </table>
    </details>
  );
}
