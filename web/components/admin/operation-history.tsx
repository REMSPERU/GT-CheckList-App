'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { Correction, HvacSnapshot, HvacUnit } from '@/lib/hvac-services';
import { unitLabels } from '@/lib/hvac-services';
import { operationHref } from '@/lib/property-checklist-routes';
import { getSupabaseClient } from '@/lib/supabase-browser';
import { formatDate, limaTimestamp } from '@/utils/date';
import { percent } from './property-metrics';

interface Revision {
  day: string;
  revision: number;
  computed: string;
  percent: number | null;
  coverage: number | null;
  correction: Correction | null;
}
const surface = 'rounded-2xl border border-slate-200 bg-white p-4 shadow-sm';
const button = 'font-semibold text-emerald-900 hover:underline';

function Reason({
  change,
  propertyId,
}: {
  change: Correction;
  propertyId: string;
}) {
  const back = encodeURIComponent(operationHref(propertyId));
  return (
    <div className="mt-1 text-xs leading-relaxed text-slate-600">
      Sincronización posterior al cierre ·{' '}
      <Link
        className={button}
        href={'/admin/checklist/' + change.response + '?returnTo=' + back}>
        {change.code || 'Ver respuesta'}
      </Link>
      <div>
        Registro {limaTimestamp(change.submitted)} · Sincronización{' '}
        {limaTimestamp(change.received)} (Lima)
      </div>
    </div>
  );
}

export function OperationHistory({
  propertyId,
  snapshot,
  percentNow,
}: {
  propertyId: string;
  snapshot: HvacSnapshot | null;
  percentNow: number | null;
}) {
  const [open, setOpen] = useState(false);
  const [before, setBefore] = useState<string | null>(null);
  const [list, setList] = useState<Revision[]>();
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!open) return;
    let active = true;
    async function load() {
      try {
        const { data, error } = await getSupabaseClient().rpc(
          'get_operation_history',
          { p_property: propertyId, p_before: before },
        );
        if (error || !data) throw error;
        if (active) {
          setList(data);
          setError(false);
        }
      } catch {
        if (active) setError(true);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [open, before, propertyId, snapshot?.at, retry]);
  function go(day: string | null) {
    setList(undefined);
    setBefore(day);
  }
  return (
    <section className={surface}>
      {snapshot?.correction && (
        <div className="mb-3 rounded-lg bg-amber-50 px-3 py-2">
          <strong>
            Recalculado el {limaTimestamp(snapshot.at)} ·{' '}
            <span className="whitespace-nowrap">
              {percent(snapshot.correction.previous)} → {percent(percentNow)}
            </span>
          </strong>
          <Reason propertyId={propertyId} change={snapshot.correction} />
        </div>
      )}
      <details onToggle={e => setOpen(e.currentTarget.open)}>
        <summary className="cursor-pointer font-bold text-emerald-950">
          Historial de cierres
        </summary>
        {error ? (
          <button className={button} onClick={() => setRetry(n => n + 1)}>
            Reintentar consulta
          </button>
        ) : !list ? (
          <p role="status">Cargando cierres…</p>
        ) : (
          <>
            {!list.length && <p className="mt-3">Sin cierres.</p>}
            {list.map(row => (
              <article
                className="mt-3 border-t border-slate-100 pt-3"
                key={row.day + ':' + row.revision}>
                <div className="flex flex-wrap justify-between gap-2">
                  <strong>
                    {formatDate(row.day)} ·{' '}
                    {row.revision === 1
                      ? 'Cierre original'
                      : 'Recálculo ' + (row.revision - 1)}
                  </strong>
                  <div className="tabular-nums">
                    <span className="font-bold text-emerald-900">
                      {percent(row.percent)}
                    </span>{' '}
                    · Peso evaluado {percent(row.coverage)}
                  </div>
                </div>
                <p className="text-xs text-slate-500">
                  Calculado el {limaTimestamp(row.computed)} (Lima)
                </p>
                {row.correction && (
                  <Reason propertyId={propertyId} change={row.correction} />
                )}
              </article>
            ))}
            <div className="mt-3 flex justify-between gap-4">
              {before && (
                <button className={button} onClick={() => go(null)}>
                  Más recientes
                </button>
              )}
              {new Set(list.map(r => r.day)).size === 14 && (
                <button
                  className={button}
                  onClick={() => go(list[list.length - 1].day)}>
                  Anteriores
                </button>
              )}
            </div>
          </>
        )}
      </details>
    </section>
  );
}

function percentFor(units: HvacUnit[]) {
  let total = 0,
    points = 0;
  for (const u of units)
    if (u.score !== null && u.weight) {
      total += u.weight;
      points += u.weight * u.score;
    }
  return percent(total ? points / total : null);
}

function GroupCoverage({ items }: { items: HvacUnit[] }) {
  const eligible = items.filter(u => (u.weight ?? 0) > 0);
  const assessed = eligible.filter(u => u.score !== null);
  const weight = (units: HvacUnit[]) =>
    units.reduce((total, u) => total + (u.weight ?? 0), 0);
  return (
    <span className="mt-1 block text-xs text-slate-600 tabular-nums">
      {eligible.length ? (
        <>
          {assessed.length} de {eligible.length} evaluados · Peso evaluado{' '}
          {percent(weight(assessed))} de {percent(weight(eligible))}
        </>
      ) : (
        'Sin peso asignado'
      )}
    </span>
  );
}

export function ClosedGroups({ units }: { units: HvacUnit[] }) {
  if (!units.length) return null;
  const groups = new Map<string, HvacUnit[]>();
  for (const unit of units) {
    const key = unit.system_name + ' · ' + unit.group_name;
    const items = groups.get(key) ?? [];
    items.push(unit);
    groups.set(key, items);
  }
  return (
    <section className={surface}>
      <h3 className="mb-3 font-bold text-emerald-950">
        Resultado por categoría
      </h3>
      {Array.from(groups)
        .sort(([a], [b]) => a.localeCompare(b, 'es'))
        .map(([title, items]) => (
          <details key={title} className="border-t border-slate-100 py-3">
            <summary className="cursor-pointer">
              <strong className="float-right tabular-nums text-emerald-950">
                {percentFor(items)}
              </strong>
              {title}
              <GroupCoverage items={items} />
            </summary>
            <div className="mt-2 divide-y divide-slate-200 rounded-lg bg-slate-50 px-3 text-xs">
              {items.map(u => (
                <div
                  key={u.id}
                  className="flex flex-wrap justify-between gap-2 py-2">
                  <span>
                    {u.code || 'Sin código'} · {unitLabels[u.state]}
                  </span>
                  <span className="tabular-nums">
                    Peso {percent(u.weight)} ·{' '}
                    <strong>{percent(u.score)}</strong>
                  </span>
                </div>
              ))}
            </div>
          </details>
        ))}
    </section>
  );
}
