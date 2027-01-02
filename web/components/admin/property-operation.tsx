'use client';

import {
  operationSettings,
  operationReport,
} from '@/modules/operability/repositories/reports';

import { LoadingPanel } from '@/components/ui/request-status';
import { useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import type { AdminPropertyRow } from '@/types/admin';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { ClosurePicker } from './closure-picker';
import { type Settings } from '@/lib/operation-weights';
import { operationBreakdown } from '@/lib/operation-breakdown';
import {
  ClosureChanges,
  OperationHistory,
  startDay,
} from './operation-history';
import type { HvacSnapshot } from '@/lib/hvac-services';
import { operationHref } from '@/lib/property-checklist-routes';
import styles from './operation-history.module.css';

import { getSupabaseClient } from '@/lib/supabase-browser';
import {
  listPropertyHvacOperability,
  type PropertyHvacOperability,
} from '@/services/admin/properties.service';
import { OperationOverview } from './operation-overview';

const ChecklistWeights = dynamic(() => import('./checklist-weights'), {
  loading: () => <LoadingPanel>Cargando ponderaciones…</LoadingPanel>,
});
interface Overview {
  requestedDay: string | null;
  days: string[];
  metrics?: PropertyHvacOperability;
  snapshot: HvacSnapshot | null;
}

export default function PropertyOperation({
  property,
  day,
  section,
  metricHost,
  canManage,
}: {
  property: AdminPropertyRow;
  day: string | null;
  section: string | null;
  metricHost: HTMLDivElement | null;
  canManage: boolean;
}) {
  const router = useRouter();
  const propertyId = property.id;
  const requestedDay =
    day &&
    /^\d{4}-\d{2}-\d{2}$/.test(day) &&
    Number.isFinite(Date.parse(day)) &&
    new Date(day).toISOString().slice(0, 10) === day
      ? day
      : null;
  const [loaded, setReport] = useState<Overview>();
  const report = loaded?.requestedDay === requestedDay ? loaded : undefined;
  const units = canManage ? report?.snapshot?.units : undefined;
  const breakdown = useMemo(
    () => (units?.length ? operationBreakdown(units) : null),
    [units],
  );
  const [retry, setRetry] = useState(0);
  const [error, setError] = useState(false);
  const [configuration, setSettings] = useState<{
    propertyId: string;
    settings: Settings;
  }>();
  const settings =
    configuration?.propertyId === propertyId
      ? configuration.settings
      : undefined;
  const active =
    canManage && section === 'ponderaciones' ? 'ponderaciones' : 'resumen';
  const query = useSearchParams();
  const historyOpen =
    canManage && active === 'resumen' && query.get('historial') === '1';
  const validDay = (value: string | null) =>
    value &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
      ? value
      : null;
  const from = validDay(query.get('desde')),
    to = validDay(query.get('hasta'));
  const rangeParam =
    from && to && from <= to ? '&desde=' + from + '&hasta=' + to : '';

  const days = loaded?.days ?? [];
  const selected = requestedDay ?? report?.snapshot?.day ?? days[0];
  const closureParam = requestedDay ? '&cierre=' + requestedDay : '';
  const returnDay = validDay(query.get('fila'));
  const returnParam = returnDay ? '&fila=' + returnDay : '';
  function showClosure(date: string | undefined) {
    if (!date) return;

    if (historyOpen) window.scrollTo(0, 0);
    router.push(
      operationHref(propertyId) + '&cierre=' + date + rangeParam + returnParam,
      {
        scroll: false,
      },
    );
  }
  const historyHref = operationHref(propertyId) + closureParam + '&historial=1';
  const latest = days[0];
  const firstDay = rangeParam ? from! : latest ? startDay(latest, 30) : '';
  const lastDay = rangeParam ? to! : latest;
  useEffect(() => {
    let stopped = false,
      pending = false;
    async function refresh() {
      if (stopped || pending) return;
      pending = true;
      try {
        const db = getSupabaseClient();
        if (active !== 'resumen') {
          const { data, error } = await operationSettings(propertyId);
          if (error || !data) throw error;
          if (!stopped) {
            setSettings({ propertyId, settings: data });
            setError(false);
          }
          return;
        }
        let metrics: PropertyHvacOperability | undefined;
        let days: string[] = [];
        if (canManage) {
          const { data, error } = await operationReport(
            propertyId,
            requestedDay,
          );
          if (error || !data) throw error;
          metrics = data.metrics ?? undefined;
          days = data.days;
        } else {
          [metrics] = await listPropertyHvacOperability(db, propertyId);
        }
        if (!stopped) {
          setReport({
            requestedDay,
            days,
            metrics,
            snapshot: metrics?.snapshot ?? null,
          });
          setError(false);
        }
      } catch {
        if (!stopped) setError(true);
      } finally {
        pending = false;
      }
    }
    void refresh();
    const visible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    if (active !== 'resumen')
      return () => {
        stopped = true;
      };
    const timer = window.setInterval(visible, 60000);
    document.addEventListener('visibilitychange', visible);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [propertyId, canManage, active, requestedDay, retry]);
  return (
    <section className="grid min-w-0 gap-5 text-sm text-slate-800">
      {canManage && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <nav aria-label="Operatividad del inmueble" className={styles.tabs}>
            <Link
              href={operationHref(propertyId) + closureParam + rangeParam}
              scroll={false}
              aria-current={
                active === 'resumen' && !historyOpen ? 'page' : undefined
              }>
              Resumen
            </Link>
            <Link
              href={historyHref + rangeParam + returnParam}
              scroll={false}
              aria-current={historyOpen ? 'page' : undefined}>
              Historial de cierres
            </Link>
            <Link
              href={
                operationHref(propertyId, 'ponderaciones') +
                closureParam +
                rangeParam
              }
              scroll={false}
              aria-current={active === 'ponderaciones' ? 'page' : undefined}>
              Ponderaciones
            </Link>
          </nav>
          {!historyOpen &&
            active === 'resumen' &&
            (days.length > 0 || requestedDay) && (
              <ClosurePicker
                days={days}
                selected={selected}
                onChange={showClosure}
              />
            )}
        </div>
      )}
      {error && (
        <p role="alert">
          No se pudo actualizar la consulta.{' '}
          <button
            onClick={() => setRetry(n => n + 1)}
            className="font-bold underline">
            Reintentar
          </button>
        </p>
      )}
      {active !== 'resumen' ? (
        !settings ? (
          !error && <LoadingPanel>Cargando configuración…</LoadingPanel>
        ) : (
          <ChecklistWeights
            key={propertyId}
            propertyId={propertyId}
            settings={settings}
          />
        )
      ) : !report ? (
        !error && (
          <LoadingPanel variant="chart">Cargando operatividad…</LoadingPanel>
        )
      ) : (
        <>
          {historyOpen &&
            (latest ? (
              <OperationHistory
                key={[propertyId, firstDay, lastDay].join(':')}
                propertyId={propertyId}
                latest={latest}
                earliest={days[days.length - 1]}
                from={firstDay}
                to={lastDay}
                onRange={(a, b) =>
                  router.replace(historyHref + '&desde=' + a + '&hasta=' + b, {
                    scroll: false,
                  })
                }
                onSelect={showClosure}
              />
            ) : (
              <p>Sin cierres registrados.</p>
            ))}
          {canManage && !historyOpen && returnDay && (
            <Link
              className="w-fit font-semibold text-emerald-900 hover:underline"
              href={historyHref + rangeParam + returnParam}
              scroll={false}>
              ← Volver a los cierres
            </Link>
          )}
          {canManage && !historyOpen && report.snapshot && (
            <ClosureChanges
              propertyId={propertyId}
              key={report.snapshot.day}
              day={report.snapshot.day}
              changes={report.snapshot.changes ?? []}
            />
          )}
          <OperationOverview
            headerOnly={historyOpen}
            key={
              propertyId +
              ':' +
              report.snapshot?.day +
              ':' +
              report.snapshot?.revision
            }
            property={property}
            metricHost={metricHost}
            metrics={report.metrics}
            breakdown={breakdown}
            canManage={canManage}
          />
        </>
      )}
    </section>
  );
}
