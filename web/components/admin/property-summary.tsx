'use client';

import { RequestStatus } from '@/components/ui/request-status';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, ChevronDown, ChevronRight, X } from 'lucide-react';
import { getSupabaseClient } from '@/lib/supabase-browser';
import { hasOperationalObservations } from '@/lib/operation-breakdown';
import { formatUbicacion } from '@/lib/ubicacion';
import {
  operationHref,
  reportAssetHref,
} from '@/lib/property-checklist-routes';
import {
  listPropertyHvacOperability,
  listPropertyAssetLocations,
  type PropertyAssetLocation,
  type PropertyHvacOperability,
} from '@/services/admin/properties.service';
import type { AdminPropertyRow } from '@/types/admin';
import type { HvacUnit } from '@/lib/hvac-services';
import { formatDate } from '@/utils/date';
import { percent } from './property-metrics';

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
  locations,
}: {
  units: HvacUnit[];
  propertyId: string;
  down?: boolean;
  locations?: Map<string, PropertyAssetLocation>;
}) {
  if (!units.length) return null;
  const count = units.length;
  const title = down
    ? count === 1
      ? 'activo inoperativo'
      : 'activos inoperativos'
    : count === 1
      ? 'activo operativo con observaciones'
      : 'activos operativos con observaciones';
  const rows = (
    <ul className="divide-y divide-slate-100">
      {units.map(unit => {
        const row = locations?.get(unit.id);
        const group = unit.group_name || unit.family;
        const type = row?.tipo?.trim();
        const location =
          row &&
          [
            row.ubicacion?.trim() && formatUbicacion(row.ubicacion),
            row.detalle_ubicacion?.trim(),
          ]
            .filter(Boolean)
            .join(' · ');
        return (
          <li key={unit.id}>
            <Link
              prefetch={false}
              href={reportAssetHref(unit.id, operationHref(propertyId))}
              className="flex items-center gap-3 py-3 hover:text-emerald-800 hover:underline focus-visible:outline-offset-[-2px]">
              <span className="mr-auto min-w-0 wrap-anywhere">
                <span className="flex flex-wrap items-baseline gap-x-2">
                  <strong className="font-semibold">
                    {unit.code || 'Sin código'}
                  </strong>
                  {locations && (
                    <span className="text-xs text-slate-600">
                      {group}
                      {type &&
                        group?.toLowerCase() !== type.toLowerCase() &&
                        ' · ' + type}
                    </span>
                  )}
                </span>
                {(!locations || row) && (
                  <span className="mt-0.5 block text-xs leading-relaxed text-slate-600">
                    {locations ? location || 'Sin ubicación' : group}
                  </span>
                )}
              </span>
              <ChevronRight
                size={16}
                aria-hidden
                className="shrink-0 text-slate-500"
              />
            </Link>
          </li>
        );
      })}
    </ul>
  );

  if (locations) {
    return (
      <>
        <h3 className="pt-4 pb-1 font-semibold text-red-800">
          {count} {title}
        </h3>
        {rows}
      </>
    );
  }
  return (
    <details className="group">
      <summary
        className={
          'flex min-h-14 cursor-pointer list-none items-center justify-between gap-2 py-3 font-medium [&::-webkit-details-marker]:hidden ' +
          (down ? 'text-red-800' : 'text-slate-800')
        }>
        {count} {title}
        <ChevronDown
          size={16}
          aria-hidden
          className="shrink-0 text-slate-500 group-open:rotate-180"
        />
      </summary>
      {rows}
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
  const [locationError, setLocationError] = useState(false);
  const [locations, setLocations] = useState(
    () => new Map<string, PropertyAssetLocation>(),
  );
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    let active = true;
    async function load() {
      const db = getSupabaseClient();
      let row: PropertyHvacOperability | undefined;
      try {
        [row] = await listPropertyHvacOperability(db, property.id);
      } catch {
        if (active) setFailed(true);
        return;
      }
      if (!active) return;
      setResult(row ?? null);
      if (!downOnly) return;
      const ids =
        row?.snapshot?.units.filter(u => u.state === 'down').map(u => u.id) ??
        [];
      if (!ids.length) return;
      try {
        const rows = await listPropertyAssetLocations(db, property.id, ids);
        if (active) setLocations(new Map(rows.map(r => [r.id, r])));
      } catch {
        if (active) setLocationError(true);
      }
    }
    void load();
    return () => {
      active = false;
      dialog.close();
    };
  }, [property.id, downOnly]);
  const snapshot = result?.snapshot;
  const units = snapshot?.units ?? [];
  const down = units.filter(unit => unit.state === 'down');
  const low = units
    .filter(hasOperationalObservations)
    .sort((a, b) => (a.score ?? 100) - (b.score ?? 100));
  return (
    <dialog
      ref={ref}
      aria-labelledby="building-summary"
      onCancel={onDismiss}
      onClick={e => {
        if (e.target === e.currentTarget) onDismiss();
      }}
      className="m-auto max-h-[88dvh] w-[28rem] max-w-[94vw] overflow-hidden rounded-2xl bg-white text-sm text-slate-800 shadow-xl backdrop:bg-slate-950/35">
      <div className="flex max-h-[88dvh] flex-col px-5 sm:px-6">
        <button
          type="button"
          aria-label="Cerrar"
          onClick={onDismiss}
          className="absolute top-2 right-2 grid size-9 place-items-center rounded-full text-slate-600 hover:bg-slate-100">
          <X aria-hidden size={18} />
        </button>
        <header className="flex shrink-0 items-center gap-3 py-5 pr-7">
          {!downOnly && <OperabilityRing large value={result?.percent} />}
          <div>
            <p className="text-xs text-slate-600">
              {snapshot?.day
                ? (downOnly ? 'Cierre del ' : 'Operatividad · ') +
                  formatDate(snapshot.day)
                : 'Operatividad'}
            </p>
            <h2
              id="building-summary"
              className="mt-1 text-lg leading-tight font-bold tracking-tight wrap-anywhere">
              {property.name}
            </h2>
          </div>
        </header>
        <div className="divide-y divide-slate-200 overflow-y-auto overscroll-contain border-t border-slate-200 empty:hidden">
          {failed ? (
            <p role="alert" className="py-4 text-red-800">
              No se pudo cargar la operatividad.
            </p>
          ) : result === undefined ? (
            <p role="status" className="py-4">
              <RequestStatus>Consultando operatividad…</RequestStatus>
            </p>
          ) : result?.percent == null && !down.length && !low.length ? (
            <p className="py-4">Aún no hay activos evaluados.</p>
          ) : downOnly && !down.length ? (
            <p className="py-4">Sin activos inoperativos.</p>
          ) : units.length && !down.length && !low.length ? (
            <p className="py-4">Sin incidencias en los activos evaluados.</p>
          ) : (
            <>
              <EquipmentList
                units={down}
                propertyId={property.id}
                down
                locations={downOnly ? locations : undefined}
              />
              {locationError && (
                <p className="py-2 text-xs text-slate-600">
                  No se pudieron cargar las ubicaciones.
                </p>
              )}
              {!downOnly && (
                <EquipmentList units={low} propertyId={property.id} />
              )}
            </>
          )}
        </div>
        <Link
          href={operationHref(property.id)}
          className="group mb-5 flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-lg bg-[#063e38] px-4 py-2.5 font-semibold text-white transition-colors hover:bg-[#006552] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#00886d] active:bg-emerald-950">
          Ver operatividad
          <ArrowRight
            aria-hidden
            size={17}
            className="motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5"
          />
        </Link>
      </div>
    </dialog>
  );
}
