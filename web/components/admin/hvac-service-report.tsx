'use client';

import Link from 'next/link';
import { AlertTriangle, ChevronDown } from 'lucide-react';
import {
  hvacReport,
  isChiller,
  unitLabels,
  type HvacUnit,
  type HvacPlan,
} from '@/lib/hvac-services';
import {
  operationHref,
  reportAssetHref,
} from '@/lib/property-checklist-routes';
import { percent } from './property-metrics';

const ratio = (n: number | null) =>
  n === null ? 'Pendiente' : percent(n * 100);
const columns =
  'grid grid-cols-[minmax(0,1fr)_6rem] @md:grid-cols-[minmax(0,1fr)_5rem_6rem] @2xl:grid-cols-[minmax(0,1fr)_8rem_9rem_8rem] items-center gap-x-2 px-4 py-3 @2xl:px-5 text-right';

export default function ServiceReport({
  propertyId,
  plan,
  units,
}: {
  propertyId: string;
  plan: HvacPlan;
  units: HvacUnit[];
}) {
  const result = hvacReport(plan, units);
  const unverified = units.filter(u => u.state === 'unverified').length;
  const pending = result.rows.filter(r => r.coverage === null).length;
  return (
    <>
      {!!result.critical.length && (
        <div
          role="alert"
          className="flex gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-amber-950">
          <AlertTriangle size={18} />
          <div>
            <strong>Revisar equipos críticos</strong>
            <div>{result.critical.map(u => u.code).join(' · ')}</div>
          </div>
        </div>
      )}
      <section className="@container min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <header className="flex flex-wrap items-center justify-between gap-3 p-5">
          <div>
            <h2 className="text-base font-bold text-emerald-950">
              Disponibilidad de servicios HVAC
            </h2>
            {pending > 0 && (
              <p className="mt-1 text-xs text-slate-600">
                {result.rows.length - pending} de {result.rows.length} servicios
                evaluados
                {unverified > 0
                  ? ' · ' + unverified + ' en stand by sin verificar'
                  : ''}
              </p>
            )}
          </div>
          <strong className="text-lg tabular-nums text-emerald-900">
            {result.score === null ? 'Pendiente' : percent(result.score)}
          </strong>
        </header>
        {!result.configured && (
          <div className="flex flex-wrap justify-between gap-2 border-t border-amber-100 bg-amber-50 px-5 py-3 text-amber-950">
            <span>
              Falta confirmar la demanda y la distribución de la planta.
            </span>
            <Link
              href={operationHref(propertyId, 'respaldo')}
              scroll={false}
              className="font-bold underline">
              Revisar planta
            </Link>
          </div>
        )}
        <div
          className={
            columns + ' bg-slate-50 text-xs font-semibold text-slate-600'
          }>
          <span className="text-left">Servicio</span>
          <span className="hidden @md:block">Peso</span>
          <span>Disponible</span>
          <span className="hidden @2xl:block">Aporte</span>
        </div>
        {result.rows.map(row => {
          const loss = row.links.some(s => s.backup === 'Respaldo perdido');
          return (
            <details key={row.name} className="group border-t border-slate-100">
              <summary
                className={
                  columns +
                  ' cursor-pointer list-none tabular-nums hover:bg-slate-50'
                }>
                <span className="flex min-w-0 items-center gap-2 text-left font-semibold [overflow-wrap:anywhere]">
                  <ChevronDown
                    size={15}
                    className="shrink-0 -rotate-90 text-emerald-700 group-open:rotate-0"
                  />
                  <span>
                    {row.name}
                    {loss && (
                      <span className="block text-xs text-amber-800">
                        Respaldo perdido
                      </span>
                    )}
                  </span>
                </span>
                <span className="hidden @md:block">{percent(row.weight)}</span>
                <span
                  className={
                    row.coverage === null
                      ? 'text-slate-500'
                      : row.coverage < 1
                        ? 'font-bold text-amber-800'
                        : 'font-bold text-emerald-800'
                  }>
                  {ratio(row.coverage)}
                </span>
                <span className="hidden @2xl:block">
                  {percent(row.contribution)}
                </span>
              </summary>
              <div className="grid gap-3 bg-slate-50 px-4 py-3 @2xl:px-10">
                <span className="@md:hidden">Peso · {percent(row.weight)}</span>
                <span className="@2xl:hidden">
                  Aporte · {percent(row.contribution)}
                </span>
                {row.links.map(stage => (
                  <div key={stage.name}>
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-1">
                      <strong>{stage.name}</strong>
                      <span className="text-xs font-semibold text-slate-600">
                        {stage.coverage !== null &&
                          stage.available +
                            ' / ' +
                            stage.demand +
                            (isChiller(stage.name)
                              ? ' TR'
                              : stage.demand === 1
                                ? ' equipo'
                                : ' equipos') +
                            ' · '}
                        {stage.backup}
                      </span>
                    </div>
                    <ul className="grid max-h-60 gap-x-6 overflow-auto @2xl:grid-cols-2">
                      {stage.members.map(u => (
                        <li
                          key={u.id}
                          className="flex flex-wrap justify-between gap-2 border-t border-slate-200 py-2 text-xs">
                          <Link
                            className="font-semibold text-emerald-900 hover:underline"
                            href={reportAssetHref(
                              u.id,
                              operationHref(propertyId),
                            )}>
                            {u.code}
                          </Link>
                          <span
                            className={
                              u.state === 'down'
                                ? 'font-bold text-rose-800'
                                : 'text-slate-600'
                            }>
                            {unitLabels[u.state]}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </details>
          );
        })}
      </section>
    </>
  );
}
