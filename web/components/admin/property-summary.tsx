'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ChevronDown, ChevronRight, X } from 'lucide-react';
import { getSupabaseClient } from '@/lib/supabase-browser';
import {
  hasOperationalObservations,
  operationBreakdown,
} from '@/lib/operation-breakdown';
import {
  operationHref,
  reportAssetHref,
} from '@/lib/property-checklist-routes';
import {
  listPropertyHvacOperability,
  type PropertyHvacOperability,
} from '@/services/admin/properties.service';
import type { AdminPropertyRow } from '@/types/admin';
import type { HvacUnit } from '@/lib/hvac-services';
import { formatDate } from '@/utils/date';
import { impactPercent, percent, WeightDetails } from './property-metrics';

export function OperabilityRing({
  value,
  large = false,
}: {
  value?: number | null;
  large?: boolean;
}) {
  const fill = value == null ? 0 : Math.max(0, Math.min(100, value));
  return (
    <span
      className={
        'relative inline-grid shrink-0 place-items-center rounded-full bg-white font-semibold tracking-tight text-emerald-950 tabular-nums ' +
        (large ? 'size-[76px] text-base' : 'size-[60px] text-[13px]')
      }>
      <svg
        viewBox="0 0 40 40"
        aria-hidden
        className="absolute inset-0 size-full -rotate-90"
        fill="none"
        strokeWidth="2.7">
        <circle cx="20" cy="20" r="18.5" stroke="#dfeae5" />
        <circle
          cx="20"
          cy="20"
          r="18.5"
          stroke="#208560"
          pathLength="100"
          strokeDasharray={fill + ' 100'}
        />
      </svg>
      {percent(value).replace(' %', '%')}
    </span>
  );
}

function EquipmentList({
  units,
  propertyId,
  down = false,
  expanded,
}: {
  units: HvacUnit[];
  propertyId: string;
  down?: boolean;
  expanded: boolean;
}) {
  if (!units.length) return null;
  const count = units.length;
  const title = down
    ? count === 1
      ? 'equipo inoperativo'
      : 'equipos inoperativos'
    : count === 1
      ? 'equipo operativo con observaciones'
      : 'equipos operativos con observaciones';
  return (
    <details open={expanded} className="group border-t border-slate-200">
      <summary
        className={
          'flex min-h-14 cursor-pointer list-none items-center justify-between gap-2 py-3 font-medium [&::-webkit-details-marker]:hidden ' +
          (down ? 'text-red-700' : 'text-slate-800')
        }>
        {count} {title}{' '}
        <ChevronDown
          size={16}
          aria-hidden
          className="shrink-0 text-slate-500 group-open:rotate-180"
        />
      </summary>
      <ul className="mb-3 divide-y divide-slate-100">
        {units.map(unit => (
          <li key={unit.id}>
            <Link
              href={reportAssetHref(unit.id, operationHref(propertyId))}
              className="flex items-center gap-2 py-2 hover:text-emerald-800 hover:underline">
              <span className="mr-auto min-w-0">
                <span className="block font-semibold wrap-anywhere">
                  {unit.code || 'Sin código'}
                </span>
                <span className="text-xs text-slate-600">
                  {unit.group_name || unit.family}
                </span>
              </span>
              {!down && (
                <strong className="tabular-nums">{percent(unit.score)}</strong>
              )}
              <ChevronRight size={16} aria-hidden className="text-slate-500" />
            </Link>
          </li>
        ))}
      </ul>
    </details>
  );
}

export function PropertySummary({
  property,
  downOnly,
  onDismiss,
}: {
  property: AdminPropertyRow;
  downOnly: boolean;
  onDismiss: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [result, setResult] = useState<PropertyHvacOperability | null>();
  const [failed, setFailed] = useState(false);
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    let active = true;
    listPropertyHvacOperability(getSupabaseClient(), property.id)
      .then(([row]) => {
        if (active) setResult(row ?? null);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
      dialog.close();
    };
  }, [property.id]);
  const snapshot = result?.snapshot;
  const units = snapshot?.units ?? [];
  const down = units.filter(unit => unit.state === 'down');
  const low = units
    .filter(hasOperationalObservations)
    .sort((a, b) => (a.score ?? 100) - (b.score ?? 100));
  const breakdown = expanded && units.length ? operationBreakdown(units) : null;
  return (
    <dialog
      ref={ref}
      aria-labelledby="building-summary"
      onCancel={onDismiss}
      onClick={e => {
        if (e.target === e.currentTarget) onDismiss();
      }}
      className="m-auto max-h-[88dvh] w-[28rem] max-w-[95vw] overscroll-contain rounded-2xl bg-white text-sm text-slate-800 shadow-xl backdrop:bg-slate-950/35">
      <div className="px-5 sm:px-6">
        <button
          type="button"
          aria-label="Cerrar"
          onClick={onDismiss}
          className="absolute top-2 right-2 grid size-9 place-items-center rounded-full text-slate-600 hover:bg-slate-100">
          <X aria-hidden size={18} />
        </button>
        <header className="flex items-center gap-3 py-5 pr-6">
          <OperabilityRing large value={result?.percent} />
          <div>
            <p className="text-xs text-slate-600">
              Operatividad{snapshot?.day && ' · ' + formatDate(snapshot.day)}
            </p>
            <h2
              id="building-summary"
              className="mt-1 text-lg leading-tight font-bold tracking-tight wrap-anywhere">
              {property.name}
            </h2>
          </div>
        </header>
        {failed ? (
          <p role="alert" className="pb-4 text-red-800">
            No se pudo cargar la operatividad.
          </p>
        ) : result === undefined ? (
          <p className="pb-4" role="status">
            Cargando…
          </p>
        ) : (
          <>
            <EquipmentList
              units={down}
              propertyId={property.id}
              down
              expanded
            />
            {!downOnly && (
              <EquipmentList
                units={low}
                propertyId={property.id}
                expanded={!down.length}
              />
            )}
            {!units.length || (!down.length && (downOnly || !low.length)) ? (
              <p className="border-t border-slate-200 py-4">
                {result?.percent == null
                  ? 'Aún no hay equipos evaluados.'
                  : !units.length
                    ? result.assessed_assets +
                      ' de ' +
                      result.hvac_assets +
                      ' equipos evaluados'
                    : downOnly
                      ? 'Sin equipos inoperativos.'
                      : 'Todos los equipos evaluados alcanzaron el 100 %.'}
              </p>
            ) : null}
            {units.length > 0 && result?.coverage != null && (
              <div className="border-t border-slate-200">
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() => setExpanded(v => !v)}
                  className="flex w-full items-center justify-between gap-2 py-4 font-semibold text-emerald-800 hover:underline">
                  {expanded ? 'Ocultar desglose' : 'Ver desglose'}
                  <ChevronDown
                    size={16}
                    aria-hidden
                    className={expanded ? 'rotate-180' : ''}
                  />
                </button>
                {breakdown && (
                  <>
                    {!!breakdown.loss && (
                      <div className="flex justify-between gap-3 pb-3 font-semibold">
                        <span>Impacto total</span>
                        <span className="tabular-nums">
                          {impactPercent(breakdown.loss)}
                        </span>
                      </div>
                    )}
                    {breakdown.groups
                      .filter(g => g.loss)
                      .map(g => (
                        <div
                          key={g.key}
                          className="flex justify-between gap-4 border-t border-slate-100 py-2 text-slate-700">
                          <span>{g.name}</span>
                          <span className="shrink-0 tabular-nums">
                            {impactPercent(g.loss)}
                          </span>
                        </div>
                      ))}
                    <div className="mt-2 flex flex-wrap justify-between gap-x-2 border-t border-slate-200 pt-3">
                      <span>Equipos evaluados</span>
                      <strong>
                        {result.hvac_assets > 0 &&
                          percent(
                            (100 * result.assessed_assets) / result.hvac_assets,
                          ) + ' '}
                        ({result.assessed_assets} de {result.hvac_assets})
                      </strong>
                    </div>
                    <WeightDetails
                      coverage={result.coverage}
                      groups={breakdown.groups}
                    />
                  </>
                )}
              </div>
            )}
          </>
        )}
        <Link
          href={operationHref(property.id)}
          className="flex items-center gap-1 border-t border-slate-200 py-4 font-medium text-emerald-800 hover:underline">
          Abrir operatividad
          <ChevronRight aria-hidden size={16} />
        </Link>
      </div>
    </dialog>
  );
}
