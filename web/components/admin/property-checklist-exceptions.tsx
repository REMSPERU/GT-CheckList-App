'use client';

import { useEffect, useState } from 'react';
import { getSupabaseClient } from '@/lib/supabase-browser';
import {
  PropertyChecklistPicker,
  type PropertyPickerProps,
} from './checklist-component-picker';
import {
  questionLabel,
  type ChecklistTarget,
} from '@/lib/checklist-components';
import {
  AssetQuestionOptions,
  loadAssetQuestions,
  type AssetQuestion,
} from './asset-checklist-questions';

interface Asset {
  id: string;
  codigo: string | null;
  checklist_excluded_question_ids: string[];
}

export function PropertyChecklistExceptions({
  propertyId,
  equipmentTypes,
  assets,
}: PropertyPickerProps & { propertyId: string }) {
  return (
    <section className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-5">
      <h2 className="m-0 text-base font-bold text-slate-900">
        Excepciones por activo
      </h2>
      <PropertyChecklistPicker
        key={propertyId}
        assets={assets}
        equipmentTypes={equipmentTypes}>
        {target => <AssetList propertyId={propertyId} target={target} />}
      </PropertyChecklistPicker>
    </section>
  );
}

function AssetList({
  propertyId,
  target,
}: {
  propertyId: string;
  target: ChecklistTarget;
}) {
  const typeId = target.id;
  const [assets, setAssets] = useState<Asset[]>([]);
  const [questions, setQuestions] = useState<AssetQuestion[] | null>(null);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState('');
  const [limit, setLimit] = useState(25);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    async function load() {
      const db = getSupabaseClient();
      const rows: Asset[] = [];
      const template = await loadAssetQuestions(propertyId, typeId);
      for (let from = 0; active; from += 500) {
        const result = await db
          .from('equipos')
          .select('id,codigo,checklist_excluded_question_ids')
          .eq('id_property', propertyId)
          .eq('id_equipamento', typeId)
          .order('codigo')
          .order('id')
          .range(from, from + 499)
          .returns<Asset[]>();
        if (result.error) throw result.error;
        rows.push(...result.data);
        if (result.data.length < 500) break;
      }
      if (active) {
        setAssets(rows);
        setQuestions(template);
      }
    }
    void load().catch(() => {
      if (active) setError(true);
    });
    return () => {
      active = false;
    };
  }, [propertyId, typeId, attempt]);

  if (error)
    return (
      <div role="alert">
        No se pudieron cargar los activos.{' '}
        <button
          type="button"
          className="font-semibold text-emerald-800"
          onClick={() => {
            setError(false);
            setAttempt(n => n + 1);
          }}>
          Reintentar
        </button>
      </div>
    );
  if (!questions) return <p role="status">Cargando activos…</p>;
  const scoped = assets.filter(asset => target.assets.has(asset.id));
  if (!scoped.length) return <p>No hay activos de este tipo en el inmueble.</p>;
  if (!questions.length)
    return <p>Este tipo de activo aún no tiene preguntas asignadas.</p>;
  const filtered = scoped.filter(asset =>
    [asset.codigo, target.assets.get(asset.id)].some(code =>
      (code || '').toLowerCase().includes(search.trim().toLowerCase()),
    ),
  );
  return (
    <>
      <label className="grid gap-1 text-sm font-semibold">
        Buscar por código
        <input
          type="search"
          className="min-h-10 rounded-lg border border-slate-300 px-3"
          value={search}
          onChange={e => {
            setSearch(e.target.value);
            setLimit(25);
          }}
        />
      </label>
      {!filtered.length && <p>No se encontraron activos con ese código.</p>}
      <ul className="divide-y divide-slate-200">
        {filtered.slice(0, limit).map(asset => {
          const excluded = questions.filter(q =>
            asset.checklist_excluded_question_ids.includes(q.id),
          );
          const open = selected === asset.id;
          return (
            <li key={asset.id} className="py-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <strong>{asset.codigo || 'Sin código'}</strong>
                  {target.assets.get(asset.id) && (
                    <p className="text-xs text-slate-500">
                      Activo principal · {target.assets.get(asset.id)}
                    </p>
                  )}
                  {excluded.length ? (
                    <div className="mt-1 text-sm text-slate-700">
                      <span className="font-semibold">No aplican</span>
                      <ul>
                        {excluded.map(q => (
                          <li key={q.id}>{questionLabel(q.text)}</li>
                        ))}
                      </ul>
                    </div>
                  ) : (
                    <p className="text-sm text-slate-500">
                      Todas las preguntas aplican
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  aria-expanded={open}
                  aria-label={
                    (open ? 'Cerrar' : 'Editar preguntas de') +
                    ' ' +
                    (asset.codigo || asset.id)
                  }
                  className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-bold text-emerald-800"
                  onClick={() => setSelected(open ? '' : asset.id)}>
                  {open ? 'Cerrar' : 'Editar'}
                </button>
              </div>
              {open && (
                <div className="mt-3 rounded-lg bg-slate-50 p-3">
                  <AssetQuestionOptions
                    assetId={asset.id}
                    questions={questions}
                    excluded={asset.checklist_excluded_question_ids}
                    onSaved={ids =>
                      setAssets(rows =>
                        rows.map(row =>
                          row.id === asset.id
                            ? { ...row, checklist_excluded_question_ids: ids }
                            : row,
                        ),
                      )
                    }
                  />
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {filtered.length > limit && (
        <button
          type="button"
          className="justify-self-start font-semibold text-emerald-800"
          onClick={() => setLimit(x => x + 25)}>
          Ver más activos
        </button>
      )}
    </>
  );
}
