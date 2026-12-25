'use client';

import { createPortal } from 'react-dom';
import { OperabilityRing } from './property-summary';
import type { AdminPropertyRow } from '@/types/admin';
import type { PropertyHvacOperability } from '@/services/admin/properties.service';
import type { OperationSummary } from '@/lib/operation-breakdown';
import type { ClosureReading } from '@/lib/hvac-services';
import { formatDate } from '@/utils/date';
import { percent } from './property-metrics';
import { OperationViews } from './operation-views';

export function OperationOverview({
  headerOnly,
  property,
  metricHost,
  metrics,
  breakdown,
  canManage,
}: {
  headerOnly: boolean;
  property: AdminPropertyRow;
  metricHost: HTMLDivElement | null;
  metrics?: PropertyHvacOperability;
  breakdown: OperationSummary | null;
  canManage: boolean;
}) {
  const snap = metrics?.snapshot;
  const score = metrics?.percent ?? null;
  const count = metrics?.assessed_assets ?? 0;
  const readings = new Map<string, ClosureReading[]>();
  for (const r of snap?.readings ?? []) {
    const items = readings.get(r.asset) ?? [];
    items.push(r);
    readings.set(r.asset, items);
  }
  const heading = !metrics
    ? 'Sin cierre disponible'
    : score == null
      ? 'Sin evaluación'
      : 'Operatividad del inmueble';
  return (
    <>
      {metricHost &&
        createPortal(
          <>
            <OperabilityRing value={score} large />
            <div>
              Operatividad
              {snap?.day && <small>{formatDate(snap.day)}</small>}
            </div>
          </>,
          metricHost,
        )}
      {headerOnly ? null : snap && breakdown && canManage ? (
        <OperationViews
          propertyId={property.id}
          day={snap.day}
          categories={breakdown.categories}
          readings={readings}
          pending={!!snap.pending}
        />
      ) : (
        <div className="grid min-w-0 items-center gap-x-6 gap-y-2 border-b border-slate-200 pb-5 sm:grid-cols-[1fr_auto]">
          <div className="min-w-0">
            <h2 className="text-lg leading-tight font-bold tracking-tight text-slate-950 lg:text-[21px]">
              {heading}
            </h2>
            {!!count && (
              <p className="mt-2 text-sm text-slate-600">
                {count === 1
                  ? '1 activo evaluado'
                  : count + ' activos evaluados'}
              </p>
            )}
            {!canManage && snap?.day && (
              <p className="mt-1 text-slate-600">
                Cierre del {formatDate(snap.day)}
              </p>
            )}
            {snap?.pending && (
              <p className="mt-1 text-amber-900">Cierre pendiente</p>
            )}
          </div>
          {!canManage && metrics?.coverage != null && score != null && (
            <details className="mt-3 text-emerald-900">
              <summary className="cursor-pointer font-semibold">
                Alcance del cierre
              </summary>
              Los activos evaluados representan el {percent(metrics.coverage)}{' '}
              del peso del inmueble.
            </details>
          )}
        </div>
      )}
    </>
  );
}
