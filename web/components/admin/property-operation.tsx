'use client';

import { useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { plantMembers, type Settings } from '@/lib/operation-weights';
import { operationBreakdown } from '@/lib/operation-breakdown';
import { OperationHistory } from './operation-history';
import { OperationBreakdown } from './operation-breakdown';
import type { HvacSnapshot } from '@/lib/hvac-services';
import { operationHref } from '@/lib/property-checklist-routes';
import { getSupabaseClient } from '@/lib/supabase-browser';
import {
  listPropertyHvacOperability,
  type PropertyHvacOperability,
} from '@/services/admin/properties.service';
import { PropertyMetrics } from './property-metrics';

const ChecklistWeights = dynamic(() => import('./checklist-weights'));
const ServiceReport = dynamic(() => import('./hvac-service-report'));
const PlantSettings = dynamic(() => import('./hvac-requirements'));

function serviceUnits(units: HvacSnapshot['units']) {
  const members = units.filter(u => u.family);
  const total = members.reduce((sum, u) => sum + (u.weight ?? 0), 0);
  return members.map(u => ({
    ...u,
    weight: total ? ((u.weight ?? 0) * 100) / total : null,
  }));
}

interface Overview {
  metrics?: PropertyHvacOperability;
  snapshot: HvacSnapshot | null;
}

export default function PropertyOperation({
  propertyId,
  section,
  canManage,
}: {
  propertyId: string;
  section: string | null;
  canManage: boolean;
}) {
  const [report, setReport] = useState<Overview>();
  const units = canManage ? report?.snapshot?.units : undefined;
  const breakdown = useMemo(
    () => (units?.length ? operationBreakdown(units) : null),
    [units],
  );
  const [retry, setRetry] = useState(0);
  const [error, setError] = useState(false);
  const [settings, setSettings] = useState<Settings>();
  const configured = canManage && !!(settings?.hvac || report?.snapshot?.hvac);
  const active =
    canManage && (section === 'ponderaciones' || section === 'respaldo')
      ? section
      : 'resumen';
  useEffect(() => {
    let stopped = false,
      pending = false;
    async function refresh() {
      if (stopped || pending) return;
      pending = true;
      try {
        const db = getSupabaseClient();
        if (active !== 'resumen') {
          const { data, error } = await db.rpc('get_operation_settings', {
            p_property: propertyId,
          });
          if (error || !data) throw error;
          if (!stopped) {
            setSettings(data);
            setError(false);
          }
          return;
        }
        const [metrics] = await listPropertyHvacOperability(db, propertyId);
        if (!stopped) {
          setReport({
            metrics,
            snapshot: canManage ? (metrics?.snapshot ?? null) : null,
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
  }, [propertyId, canManage, active, retry]);
  const links = [
    { id: 'resumen', label: 'Resumen' },
    { id: 'ponderaciones', label: 'Ponderaciones' },
    { id: 'respaldo', label: 'Demanda y respaldo' },
  ] as const;
  return (
    <section className="grid min-w-0 gap-4 text-sm text-slate-800">
      {canManage && (
        <nav
          aria-label="Operatividad del inmueble"
          className="flex flex-wrap gap-1 rounded-xl border border-slate-200 bg-white p-1.5">
          {links
            .filter(l => l.id !== 'respaldo' || configured)
            .map(l => (
              <Link
                key={l.id}
                href={operationHref(propertyId, l.id)}
                scroll={false}
                aria-current={l.id === active ? 'page' : undefined}
                className="rounded-lg px-4 py-2 font-bold text-slate-600 hover:bg-slate-100 aria-[current=page]:bg-emerald-950 aria-[current=page]:text-white">
                {l.label}
              </Link>
            ))}
        </nav>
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
          !error && <p role="status">Cargando configuración…</p>
        ) : active === 'ponderaciones' ? (
          <ChecklistWeights propertyId={propertyId} settings={settings} />
        ) : settings.hvac ? (
          <PlantSettings
            propertyId={propertyId}
            initial={settings.hvac}
            units={plantMembers(settings.assets)}
            version={settings.version}
            onSaved={() => setRetry(n => n + 1)}
          />
        ) : (
          <p>Sin configuración de respaldo.</p>
        )
      ) : !report ? (
        !error && <p role="status">Cargando operatividad…</p>
      ) : (
        <>
          <PropertyMetrics
            metrics={report.metrics}
            groups={breakdown?.groups}
          />
          {breakdown && <OperationBreakdown breakdown={breakdown} />}
          {canManage && (
            <OperationHistory
              propertyId={propertyId}
              snapshot={report.snapshot}
              percentNow={report.metrics?.percent ?? null}
            />
          )}
          {canManage && report.snapshot?.hvac && (
            <ServiceReport
              propertyId={propertyId}
              plan={report.snapshot.hvac}
              units={serviceUnits(report.snapshot.units)}
            />
          )}
        </>
      )}
    </section>
  );
}
