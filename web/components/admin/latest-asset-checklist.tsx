'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ArrowUpRight, ClipboardCheck } from 'lucide-react';

import { componentLabel } from '@/lib/checklist-components';
import { getSupabaseClient } from '@/lib/supabase-browser';
import { listAdminChecklistResponses } from '@/services/admin/checklist.service';
import type { AdminChecklistResponseRow } from '@/types/admin';
import {
  formatWeight,
  getChecklistWeightedScore,
} from '@/utils/checklist-score';
import { formatDateTime } from '@/utils/date';

interface Target {
  id: string;
  id_equipamento: string;
  codigo: string;
  equipamentos: { nombre: string } | null;
}

export function LatestAssetChecklist({
  assetId,
  typeId,
  components = [],
}: {
  assetId: string;
  typeId: string | null;
  components?: Target[];
}) {
  return (
    <section
      aria-label="Último checklist"
      className="rounded-[22px] border border-slate-200/80 bg-white px-5 shadow-sm">
      <h2 className="m-0 flex items-center gap-3 py-4 text-[13px] font-black uppercase tracking-[0.12em] text-slate-800">
        <span className="grid size-9 place-items-center rounded-xl border border-emerald-100 bg-emerald-50 text-emerald-700">
          <ClipboardCheck className="size-4" aria-hidden />
        </span>
        {components.length
          ? 'Último checklist por subcomponente'
          : 'Último checklist'}
      </h2>
      {components.length ? (
        components.map(item => (
          <LatestResult
            key={item.id + ':' + item.id_equipamento}
            id={item.id}
            typeId={item.id_equipamento}
            label={[
              componentLabel(item.equipamentos?.nombre || ''),
              item.codigo,
            ]
              .filter(Boolean)
              .join(' · ')}
          />
        ))
      ) : (
        <LatestResult
          key={assetId + ':' + typeId}
          id={assetId}
          typeId={typeId}
        />
      )}
    </section>
  );
}

function LatestResult({
  id,
  typeId,
  label,
}: {
  id: string;
  typeId: string | null;
  label?: string;
}) {
  const pathname = usePathname();
  const params = useSearchParams();
  const [attempt, retry] = useState(0);
  const [result, setResult] = useState<
    AdminChecklistResponseRow | 'error' | null
  >();
  useEffect(() => {
    let current = true;
    async function load() {
      try {
        const { items } = await listAdminChecklistResponses(
          getSupabaseClient(),
          {
            assetId: id,
            equipamentoId: typeId ?? undefined,
            page: 1,
            pageSize: 1,
          },
        );
        if (current) setResult(items[0] ?? null);
      } catch {
        if (current) setResult('error');
      }
    }
    void load();
    return () => {
      current = false;
    };
  }, [id, typeId, attempt]);

  const query = params.toString();
  const returnTo = encodeURIComponent(pathname + (query ? '?' + query : ''));
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 py-3 text-sm">
      {label && <span className="font-bold text-slate-800">{label}</span>}
      {result === 'error' ? (
        <button
          type="button"
          className="text-emerald-800 underline"
          onClick={() => {
            setResult(undefined);
            retry(n => n + 1);
          }}>
          Reintentar carga del resultado
        </button>
      ) : result ? (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <Score response={result} />
            <span className="text-slate-600">
              {formatDateTime(result.submitted_at)}
            </span>
          </div>
          <Link
            className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-3 py-2 font-bold text-emerald-900 hover:bg-emerald-100"
            href={'/admin/checklist/' + result.id + '?returnTo=' + returnTo}>
            Ver respuesta <ArrowUpRight className="size-4" aria-hidden />
          </Link>
        </>
      ) : (
        <span role="status" className="text-slate-500">
          {result === null ? 'Sin checklist' : 'Cargando resultado…'}
        </span>
      )}
    </div>
  );
}

function Score({ response }: { response: AdminChecklistResponseRow }) {
  const { percent } = getChecklistWeightedScore(response);
  if (response.estado_operatividad === 'stand_by')
    return (
      <strong>
        {response.stand_by_verificado
          ? 'Stand by verificado'
          : 'Stand by sin verificar'}
      </strong>
    );
  if (percent === null) return <strong>Sin puntaje</strong>;
  return (
    <strong
      className={
        'text-lg tabular-nums ' +
        (percent < 80 ? 'text-amber-800' : 'text-emerald-800')
      }>
      {formatWeight(percent)}%
      {response.estado_operatividad === 'inoperativo' && ' · Inoperativo'}
    </strong>
  );
}
