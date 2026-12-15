'use client';

import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import type { ChecklistAsset } from '@/lib/checklist-components';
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

interface Overview {
  metrics?: PropertyHvacOperability;
  snapshot: HvacSnapshot | null;
}

export default function PropertyOperation({
  propertyId,
  assets,
  section,
  canManage,
}: {
  propertyId: string;
  assets: ChecklistAsset[];
  section: string | null;
  canManage: boolean;
}) {
  const [report, setReport] = useState<Overview>();
  const [retry, setRetry] = useState(0);
  const [error, setError] = useState(false);
  const [hasPlant, setHasPlant] = useState(false);
  const configured =
    canManage &&
    (section === 'ponderaciones' ? hasPlant : !!report?.snapshot?.hvac);
  const active =
    canManage && section === 'ponderaciones'
      ? 'ponderaciones'
      : canManage && section === 'respaldo' && configured
        ? 'respaldo'
        : 'resumen';
  useEffect(() => {
    let stopped = false,
      pending = false;
    async function refresh() {
      if (stopped || pending) return;
      pending = true;
      try {
        const db = getSupabaseClient();
        if (canManage && section === 'ponderaciones') {
          // The weight editor fetches the readings itself. Only check whether to show the plant link.
          const { data, error } = await db
            .from('checklist_hvac_requirements')
            .select('property_id')
            .eq('property_id', propertyId)
            .maybeSingle();
          if (error) throw error;
          if (!stopped) {
            setHasPlant(!!data);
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
    if (section === 'respaldo' || section === 'ponderaciones')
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
  }, [propertyId, canManage, section, retry]);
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
      {active === 'ponderaciones' ? (
        <ChecklistWeights propertyId={propertyId} assets={assets} />
      ) : !report ? (
        !error && <p role="status">Cargando operatividad…</p>
      ) : active === 'respaldo' && report.snapshot?.hvac ? (
        <PlantSettings
          propertyId={propertyId}
          initial={report.snapshot.hvac}
          units={report.snapshot.units}
          version={report.snapshot.version}
          onSaved={() => setRetry(n => n + 1)}
        />
      ) : (
        <>
          <PropertyMetrics metrics={report.metrics} />
          {canManage && report.snapshot?.hvac && (
            <ServiceReport
              propertyId={propertyId}
              plan={report.snapshot.hvac}
              units={report.snapshot.units}
            />
          )}
        </>
      )}
    </section>
  );
}
