'use client';

import { useState } from 'react';
import { ChevronDown } from 'lucide-react';

import { unitLabels } from '@/lib/hvac-services';
import {
  hasOperationalObservations,
  type OperationSummary,
} from '@/lib/operation-breakdown';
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
      <span className="text-xs font-normal text-slate-600 @min-[35rem]:sr-only">
        Impacto<span className="sr-only"> en el inmueble</span>{' '}
      </span>
      {impactPercent(loss)}
    </span>
  );
}

export function OperationBreakdown({
  breakdown,
}: {
  breakdown: OperationSummary;
}) {
  const [filter, setFilter] = useState('all');
  const { groups, affected, loss } = breakdown;
  const filtered =
    filter === 'all'
      ? null
      : groups.flatMap(group =>
          group.items
            .filter(({ unit }) =>
              filter === 'down'
                ? unit.state === 'down'
                : hasOperationalObservations(unit),
            )
            .map(item => ({ ...item, group })),
        );
  const system = groups.every(group => group.system === groups[0].system)
    ? groups[0]?.system
    : null;
  return (
    <section className="@container min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <header className="px-4 py-4 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold text-emerald-950">
            {filtered ? 'Equipos por revisar' : 'Operatividad por categoría'}
          </h3>
          <select
            aria-label="Filtrar equipos"
            className="max-w-full rounded-lg border border-slate-300 bg-white px-2 py-2 text-sm"
            value={filter}
            onChange={event => setFilter(event.target.value)}>
            <option value="all">Todos los equipos</option>
            <option value="down">Inoperativos</option>
            <option value="observations">Operativos con observaciones</option>
          </select>
        </div>
        {!filtered && loss != null && (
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
          {filtered ? 'Equipo' : 'Categoría'}
          {system && !filtered && ' · ' + system}
        </span>
        <span>{filtered ? 'Estado' : 'Evaluados'}</span>
        <span>{filtered ? 'Resultado' : 'Operatividad'}</span>
        <span>Impacto</span>
      </div>
      {filtered ? (
        filtered.length ? (
          <ul className="divide-y divide-slate-200 px-4 text-xs sm:px-5">
            {filtered.map(item => (
              <UnitRow
                key={item.unit.id}
                group={item.group}
                item={item}
                showCategory
              />
            ))}
          </ul>
        ) : (
          <p className="px-5 py-5 text-slate-600">
            No hay equipos con este filtro.
          </p>
        )
      ) : (
        groups.map(group => (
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
                {group.items.map(item => (
                  <UnitRow key={item.unit.id} group={group} item={item} />
                ))}
              </ul>
            </div>
          </details>
        ))
      )}
    </section>
  );
}

type Group = OperationSummary['groups'][number];

function UnitRow({
  group,
  item: { unit, loss: itemLoss },
  showCategory = false,
}: {
  group: Group;
  item: Group['items'][number];
  showCategory?: boolean;
}) {
  return (
    <li className={columns + ' grid py-2'}>
      <span className="min-w-0 font-semibold text-slate-800 [overflow-wrap:anywhere] @min-[35rem]:pl-6">
        {unit.code || 'Sin código'}
        {showCategory && (
          <span className="block font-normal text-slate-600">
            {[group.system, group.name].filter(Boolean).join(' · ')}
          </span>
        )}
        {group.unitWeight == null && unit.weight != null && (
          <span className="ml-2 font-normal text-slate-500">
            Peso {percent(unit.weight)}
          </span>
        )}
      </span>
      <span className="col-start-1 row-start-2 text-slate-600 @min-[35rem]:col-auto @min-[35rem]:row-auto @min-[35rem]:text-right">
        {unitLabels[unit.state]}
        {(unit.weight ?? 0) <= 0 && ' · Sin peso'}
      </span>
      <span className="col-start-2 row-start-1 text-right font-semibold tabular-nums @min-[35rem]:col-auto @min-[35rem]:row-auto">
        {percent(unit.score)}
      </span>
      <Impact loss={itemLoss} />
    </li>
  );
}
