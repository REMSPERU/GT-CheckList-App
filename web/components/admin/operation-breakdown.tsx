import { ChevronDown } from 'lucide-react';

import { type HvacUnit, unitLabels } from '@/lib/hvac-services';
import { operationBreakdown } from '@/lib/operation-breakdown';
import { percent } from './property-metrics';

const columns =
  'items-center gap-x-3 gap-y-1 grid-cols-[minmax(0,1fr)_auto] @min-[35rem]:grid-cols-[minmax(0,1fr)_6rem_7rem_8rem]';

function impactPercent(loss: number | null) {
  if (loss == null) return '—';
  if (loss === 0) return percent(0);
  return loss < 0.01 ? '< 0.01 %' : '−' + percent(loss);
}

function Impact({ loss }: { loss: number | null }) {
  return (
    <span
      className={
        'text-right tabular-nums ' +
        (loss ? 'font-semibold text-amber-800' : 'text-slate-500')
      }>
      <span className="sr-only">Impacto en el inmueble </span>
      {impactPercent(loss)}
    </span>
  );
}

export function OperationBreakdown({ units }: { units: HvacUnit[] }) {
  if (!units.length) return null;
  const { groups, affected, loss } = operationBreakdown(units);
  const system = groups.every(group => group.system === groups[0].system)
    ? groups[0].system
    : null;
  return (
    <section className="@container min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <header className="px-4 py-4 sm:px-5">
        <h3 className="font-bold text-emerald-950">
          Operatividad por categoría
        </h3>
        {loss != null && (
          <p className="mt-1 text-sm text-slate-600">
            {affected ? (
              <>
                {affected} {affected === 1 ? 'activo' : 'activos'} por debajo
                del 100 % · Impacto total{' '}
                <strong className="font-semibold text-slate-800">
                  {impactPercent(loss)}
                </strong>
              </>
            ) : (
              'Todos los activos evaluados alcanzaron el 100 %.'
            )}
          </p>
        )}
      </header>
      <div
        aria-hidden
        className={
          columns +
          ' hidden bg-slate-50 px-5 py-2 text-right text-xs font-semibold text-slate-600 @min-[35rem]:grid'
        }>
        <span className="pl-6 text-left">
          Categoría{system && ' · ' + system}
        </span>
        <span>Evaluados</span>
        <span>Operatividad</span>
        <span>Impacto</span>
      </div>
      {groups.map(group => (
        <details key={group.key} className="group border-t border-slate-200">
          <summary
            className={
              columns +
              ' grid cursor-pointer list-none px-4 py-3 hover:bg-slate-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-emerald-800 sm:px-5 [&::-webkit-details-marker]:hidden'
            }>
            <span className="flex min-w-0 items-center gap-2">
              <ChevronDown
                size={16}
                aria-hidden
                className="shrink-0 -rotate-90 text-emerald-800 group-open:rotate-0"
              />
              <span className="min-w-0 break-words">
                <strong className="block font-semibold text-emerald-950">
                  {group.name}
                </strong>
                {group.system && !system && (
                  <span className="block text-xs text-slate-500">
                    {group.system}
                  </span>
                )}
                {group.down > 0 && (
                  <span className="block text-xs font-medium text-rose-800">
                    {group.down}{' '}
                    {group.down === 1 ? 'inoperativo' : 'inoperativos'}
                  </span>
                )}
              </span>
            </span>
            <span className="col-start-1 row-start-2 pl-6 text-xs text-slate-600 tabular-nums @min-[35rem]:col-auto @min-[35rem]:row-auto @min-[35rem]:pl-0 @min-[35rem]:text-right @min-[35rem]:text-sm">
              {group.total ? (
                <>
                  {group.assessed} de {group.total}{' '}
                  <span className="@min-[35rem]:sr-only">evaluados</span>
                </>
              ) : (
                'Sin peso'
              )}
            </span>
            <span className="col-start-2 row-start-1 text-right tabular-nums @min-[35rem]:col-auto @min-[35rem]:row-auto">
              <span className="sr-only">Operatividad </span>
              {group.score == null ? (
                <span className="text-xs text-slate-500">
                  {group.total ? 'Sin evaluar' : '—'}
                </span>
              ) : (
                <strong className="text-emerald-950">
                  {percent(group.score)}
                </strong>
              )}
            </span>
            <span className="text-right text-xs @min-[35rem]:text-sm">
              <span aria-hidden className="@min-[35rem]:hidden">
                Impacto{' '}
              </span>
              <Impact loss={group.loss} />
            </span>
          </summary>
          <div className="border-t border-slate-100 bg-slate-50 px-4 pb-2 text-xs sm:px-5">
            {group.total > 0 && (
              <div className="flex flex-wrap gap-x-5 gap-y-1 py-3 font-medium text-slate-700">
                <span>
                  Peso de la categoría en el inmueble{' '}
                  <strong>{percent(group.totalWeight)}</strong>
                </span>
                {group.assessed < group.total && (
                  <span>
                    Peso evaluado <strong>{percent(group.weight)}</strong>
                  </span>
                )}
                {group.total > 1 && group.unitWeight != null && (
                  <span>
                    Por activo <strong>{percent(group.unitWeight)}</strong>
                  </span>
                )}
              </div>
            )}
            <ul className="divide-y divide-slate-200">
              {group.items.map(({ unit, loss: itemLoss }) => (
                <li key={unit.id} className={columns + ' grid py-2'}>
                  <span className="break-all font-semibold text-slate-800 @min-[35rem]:pl-6">
                    {unit.code || 'Sin código'}
                    {group.unitWeight == null && unit.weight != null && (
                      <span className="ml-2 font-normal text-slate-500">
                        Peso {percent(unit.weight)}
                      </span>
                    )}
                  </span>
                  <span className="col-start-1 row-start-2 text-slate-600 @min-[35rem]:col-auto @min-[35rem]:row-auto @min-[35rem]:text-right">
                    {(unit.weight ?? 0) > 0
                      ? unitLabels[unit.state]
                      : 'Sin peso'}
                  </span>
                  <span className="col-start-2 row-start-1 text-right font-semibold tabular-nums @min-[35rem]:col-auto @min-[35rem]:row-auto">
                    {percent(unit.score)}
                  </span>
                  <Impact loss={itemLoss} />
                </li>
              ))}
            </ul>
          </div>
        </details>
      ))}
    </section>
  );
}
