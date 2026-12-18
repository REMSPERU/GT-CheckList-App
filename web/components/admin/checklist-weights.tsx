'use client';

import { useState } from 'react';
import { ChevronDown, LockKeyhole, Search } from 'lucide-react';
import { getSupabaseClient } from '@/lib/supabase-browser';
import {
  assetShares,
  distribution,
  type Settings,
} from '@/lib/operation-weights';
import { percent } from './property-metrics';

type Levels = Record<string, number>;
const precision = new Intl.NumberFormat('es-PE', { maximumFractionDigits: 4 });

export default function ChecklistWeights({
  propertyId,
  settings,
}: {
  propertyId: string;
  settings: Settings;
}) {
  const [saved, setSaved] = useState(settings);
  const [draft, setDraft] = useState<Levels>(settings.levels);
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const systems = distribution(settings.assets, draft);
  const term = query.trim().toLowerCase();
  const dirty = draft !== saved.levels;
  const visible = systems
    .map(s => ({
      ...s,
      groups: s.groups.filter(g => {
        const a = g.units[0];
        return (
          !term ||
          [a.system, a.group, ...g.units.map(u => u.code)].some(v =>
            v?.toLowerCase().includes(term),
          )
        );
      }),
    }))
    .filter(s => s.groups.length);

  function edit(next: Levels) {
    setDraft(next);
    setMessage('');
    setError('');
  }
  function field(key: string, label: string) {
    return (
      <label className="flex items-center gap-1.5 text-sm font-medium text-slate-500">
        <input
          className="w-24 rounded-lg border border-slate-300 bg-white px-2 py-2 text-right tabular-nums text-slate-900 focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-100"
          type="number"
          min={0}
          max={100}
          step="0.01"
          placeholder="—"
          aria-label={'Peso de ' + label}
          disabled={busy}
          value={draft[key] ?? ''}
          onChange={e => {
            const next = { ...draft };
            if (e.target.value === '') delete next[key];
            else next[key] = e.target.valueAsNumber;
            edit(next);
          }}
        />{' '}
        %
      </label>
    );
  }
  async function save() {
    if (busy || !dirty) return;
    const keys = systems.flatMap(s => [s.id, ...s.groups.map(g => g.key)]);
    const levels = Object.fromEntries(
      keys.filter(k => draft[k] != null).map(k => [k, draft[k]]),
    );
    if (
      Object.values(levels).some(
        n =>
          !Number.isFinite(n) || n < 0 || n > 100 || Number(n.toFixed(2)) !== n,
      )
    ) {
      setError('Usa porcentajes del 0 % al 100 % con hasta dos decimales.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const { data, error } = await getSupabaseClient().rpc(
        'set_operation_weights',
        { p_property: propertyId, p_version: saved.version, p_levels: levels },
      );
      if (error?.code === '40001') {
        setError(
          'Las ponderaciones cambiaron. Recarga la página antes de editar.',
        );
        return;
      }
      if (error || typeof data !== 'number') throw error;
      setSaved({ ...saved, levels, version: data });
      setDraft(levels);
      setMessage('Guardado para el próximo cierre.');
    } catch {
      setError('No se pudieron guardar las ponderaciones.');
    } finally {
      setBusy(false);
    }
  }
  if (!systems.length) return <p>Sin activos disponibles.</p>;
  return (
    <section className="grid min-w-0 gap-4 text-sm text-slate-800">
      <div className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-bold text-emerald-950">Peso por activo</h2>
            <p className="text-xs text-slate-600">
              Los activos del mismo grupo tienen el mismo peso.
            </p>
          </div>
          <div
            role="group"
            aria-label="Distribución por activo"
            className="flex rounded-xl bg-slate-100 p-1 font-semibold">
            <span className="rounded-lg bg-emerald-950 px-3 py-2 text-white">
              Equitativa
            </span>
            <button
              disabled
              className="flex items-center gap-1.5 px-3 py-2 text-slate-500">
              <LockKeyhole size={14} />
              Personalizada
            </button>
          </div>
        </div>
        <label className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 focus-within:border-emerald-600">
          <Search size={17} className="text-slate-500" />
          <input
            className="w-full outline-none"
            type="search"
            placeholder="Buscar categoría o activo"
            aria-label="Buscar categoría o activo"
            value={query}
            onChange={e => setQuery(e.target.value)}
          />
        </label>
      </div>
      {!visible.length && <p>Sin resultados.</p>}
      {visible.map(s => {
        const name = s.groups[0].units[0].system;
        return (
          <section
            key={s.id}
            className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-emerald-50 px-4 py-3">
              <h3 className="font-bold text-emerald-950">{name}</h3>
              <div className="flex items-center gap-3">
                {field(s.id, name)}
                <strong className="w-24 text-right tabular-nums text-emerald-900">
                  {percent(s.share * 100)}
                </strong>
              </div>
            </header>
            <div className="flex justify-end gap-3 px-4 py-2 text-right text-xs text-slate-500">
              <span>Peso asignado</span>
              <span className="w-24">En el inmueble</span>
            </div>
            {s.groups.map(({ key, units, share }) => {
              const title = units[0].group;
              const portion = s.share * share * 100;
              const parts = assetShares(units.map(a => a.id));
              return (
                <div
                  key={key}
                  className="grid grid-cols-[1fr_auto] items-start border-t border-slate-100 px-4 py-3 max-sm:grid-cols-1">
                  <details className="group col-span-full min-w-0 sm:row-start-1">
                    <summary className="flex min-h-10 cursor-pointer list-none items-center gap-2 sm:pr-60">
                      <ChevronDown
                        className="shrink-0 group-open:rotate-180"
                        size={16}
                      />
                      <span>
                        <strong>{title}</strong>
                        <span className="block text-xs text-slate-500">
                          {units.length}{' '}
                          {units.length === 1 ? 'activo' : 'activos'} ·{' '}
                          {percent(100 * share)} de la categoría
                        </span>
                      </span>
                    </summary>
                    <div className="mt-3 divide-y divide-slate-200 rounded-xl bg-slate-50 px-3 text-xs">
                      {units
                        .filter(
                          u =>
                            !term ||
                            [name, title, u.code].some(v =>
                              v?.toLowerCase().includes(term),
                            ),
                        )
                        .map(u => (
                          <div
                            key={u.id}
                            className="flex justify-between gap-2 py-2 tabular-nums">
                            <span>{u.code || 'Sin código'}</span>
                            <strong>
                              {precision.format(portion * parts[u.id])} %
                            </strong>
                          </div>
                        ))}
                    </div>
                  </details>
                  <div className="z-10 flex items-center justify-end gap-3 max-sm:mt-2 sm:col-start-2 sm:row-start-1">
                    {field(key, name + ' · ' + title)}
                    <strong className="w-24 text-right tabular-nums text-emerald-900">
                      {percent(portion)}
                    </strong>
                  </div>
                </div>
              );
            })}
          </section>
        );
      })}
      <footer className="sticky bottom-2 z-20 flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="mr-auto">
          {error && (
            <p role="alert" className="text-red-700">
              {error}
            </p>
          )}
          {message && (
            <p role="status" className="text-emerald-800">
              {message}
            </p>
          )}
          {!systems.some(s => s.share > 0) && (
            <p className="text-amber-800">Sin peso para el próximo cierre.</p>
          )}
        </div>
        {dirty && (
          <button
            disabled={busy}
            onClick={() => edit(saved.levels)}
            className="font-semibold text-slate-600">
            Descartar
          </button>
        )}
        <button
          className="rounded-lg bg-emerald-950 px-4 py-2.5 font-bold text-white disabled:opacity-50"
          disabled={busy || !dirty}
          onClick={() => void save()}>
          {busy ? 'Guardando…' : 'Guardar ponderaciones'}
        </button>
      </footer>
    </section>
  );
}
