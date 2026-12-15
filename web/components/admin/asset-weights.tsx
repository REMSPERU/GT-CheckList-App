'use client';

import { useEffect, useState } from 'react';
import { ChevronDown, Plus, Search } from 'lucide-react';
import type { ChecklistAsset } from '@/lib/checklist-components';
import { getSupabaseClient } from '@/lib/supabase-browser';

interface Factor {
  family: string;
  factor: number;
}
export interface AssetBudget {
  version: number;
  families: Record<string, number>;
  factors: Record<string, Factor>;
}
interface Reading {
  asset_id: string;
  score: number | null;
  weight: number | null;
}
const pct = (v: number | null, digits = 2) =>
  v === null
    ? '—'
    : v.toLocaleString('es-PE', { maximumFractionDigits: digits }) + ' %';
const input =
  'w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-right tabular-nums focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-100 disabled:opacity-60';
const card = 'rounded-2xl border border-slate-200 bg-white shadow-sm';
const sum = (values: number[]) => values.reduce((s, v) => s + v, 0);
const numeric = (value: number) => (Number.isFinite(value) ? value : '');

export function AssetWeights({
  propertyId,
  budget,
  assets,
}: {
  propertyId: string;
  budget: AssetBudget;
  assets: ChecklistAsset[];
}) {
  const [saved, setSaved] = useState(budget);
  const [draft, setDraft] = useState(budget);
  const [readings, setReadings] = useState<Reading[]>([]);
  const [stale, setStale] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState('');
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState('');
  const [search, setSearch] = useState('');
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let loading = false;
    async function refresh() {
      if (loading) return;
      loading = true;
      try {
        const { data, error, count } = await getSupabaseClient()
          .from('checklist_weighted_assets')
          .select('asset_id,score,weight', { count: 'exact' })
          .eq('property_id', propertyId)
          .abortSignal(controller.signal);
        if (error || !data || (count != null && count !== data.length))
          throw error;
        if (!controller.signal.aborted) {
          setReadings(data);
          setStale(false);
        }
      } catch {
        if (!controller.signal.aborted) setStale(true);
      } finally {
        loading = false;
      }
    }
    const visible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    void refresh();
    const timer = window.setInterval(visible, 60000);
    document.addEventListener('visibilitychange', visible);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [propertyId, saved.version, reload]);

  const inventory = assets.filter(
    a =>
      !a.checklist_parent_id &&
      a.id_equipamento &&
      a.estatus?.toUpperCase() !== 'INACTIVO',
  );
  const members = inventory
    .filter(a => draft.factors[a.id])
    .sort((a, b) => (a.codigo ?? '').localeCompare(b.codigo ?? ''));
  const available = inventory.filter(
    a =>
      !draft.factors[a.id] &&
      a.codigo?.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const scores = new Map(readings.map(r => [r.asset_id, r.score]));
  const assessed = readings.filter(
    r => r.score !== null && (r.weight ?? 0) > 0,
  );
  const evaluated = sum(assessed.map(r => r.weight ?? 0));
  const current = evaluated
    ? sum(assessed.map(r => (r.weight ?? 0) * (r.score ?? 0))) / evaluated
    : null;
  const groups = Object.entries(draft.families)
    .map(([name, base]) => {
      const units = members.filter(a => draft.factors[a.id].family === name);
      const factor = sum(units.map(a => draft.factors[a.id].factor || 0));
      return { name, base, units, factor };
    })
    .sort(
      (a, b) =>
        Number(!a.units.length) - Number(!b.units.length) ||
        a.name.localeCompare(b.name, 'es'),
    );
  const included = sum(groups.map(g => (g.factor ? g.base : 0)));
  const total = sum(groups.map(g => Math.round(g.base * 100))) / 100;
  const valid =
    total === 100 &&
    included > 0 &&
    groups.every(
      g => g.base >= 0 && g.base <= 100 && Number(g.base.toFixed(2)) === g.base,
    ) &&
    members.every(a => {
      const f = draft.factors[a.id].factor;
      return f >= 0 && f <= 1000000;
    });
  const dirty = draft !== saved;
  const term = query.trim().toLowerCase();
  const filtered = groups.filter(
    g =>
      !term ||
      g.name.toLowerCase().includes(term) ||
      g.units.some(a => a.codigo?.toLowerCase().includes(term)),
  );
  function edit(next: AssetBudget) {
    setDraft(next);
    setMessage('');
    setError('');
  }
  function assign(id: string, family: string, factor: number) {
    edit({ ...draft, factors: { ...draft.factors, [id]: { family, factor } } });
  }
  async function save() {
    if (!valid || busy || !dirty) return;
    setBusy(true);
    setError('');
    try {
      const factors = Object.fromEntries(
        members.map(a => [a.id, draft.factors[a.id]]),
      );
      const { data, error } = await getSupabaseClient().rpc(
        'set_checklist_asset_weights',
        {
          p_property: propertyId,
          p_families: draft.families,
          p_factors: factors,
          p_version: saved.version,
        },
      );
      if (error?.code === '40001') {
        setError(
          'Las ponderaciones cambiaron. Recarga la página antes de editar.',
        );
        return;
      }
      if (error || typeof data !== 'number') throw error;
      const next = { families: draft.families, factors, version: data };
      setReadings([]);
      setSaved(next);
      setDraft(next);
      setMessage('Ponderaciones guardadas.');
    } catch {
      setError(
        'No se pudieron guardar las ponderaciones. Revisa los activos y vuelve a intentarlo.',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="grid min-w-0 gap-4 text-sm text-slate-800">
      <header
        className={card + ' flex flex-wrap items-center gap-x-10 gap-y-4 p-5'}>
        <div>
          <h2 className="text-sm font-semibold">Operatividad del inmueble</h2>
          <strong className="text-3xl tabular-nums text-emerald-900">
            {stale ? '—' : pct(current)}
          </strong>
        </div>
        {!stale && readings.length > 0 && (
          <div className="min-w-44 flex-1">
            <div className="flex flex-wrap justify-between gap-1 text-xs text-slate-600">
              <span>
                {assessed.length} de{' '}
                {readings.filter(r => (r.weight ?? 0) > 0).length} activos
                evaluados
              </span>
              <span>{pct(evaluated)} del peso</span>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full bg-emerald-600"
                style={{ width: Math.min(100, evaluated) + '%' }}
              />
            </div>
          </div>
        )}
        {stale && (
          <button
            className="font-bold text-emerald-800"
            onClick={() => setReload(n => n + 1)}>
            Reintentar consulta
          </button>
        )}
      </header>
      <div className={card + ' min-w-0 overflow-hidden'}>
        <div className="flex flex-wrap items-center justify-between gap-3 p-4">
          <h3 className="font-bold">Ponderaciones por activo</h3>
          <label className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2">
            <Search size={16} aria-hidden />
            <input
              type="search"
              className="min-w-0 flex-1 outline-none"
              aria-label="Buscar familia o código"
              placeholder="Buscar familia o código"
              value={query}
              onChange={e => setQuery(e.target.value)}
            />
          </label>
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)_7rem_5rem] items-center gap-2 bg-slate-50 px-4 py-3 text-xs font-semibold text-slate-600 sm:grid-cols-[minmax(0,1fr)_9rem_8rem]">
          <span>Familia</span>
          <span className="text-right">Peso base (%)</span>
          <span className="text-right">Peso en el inmueble</span>
        </div>
        {!filtered.length && (
          <p className="p-5 text-slate-500">Sin coincidencias</p>
        )}
        {filtered.map(({ name, base, units, factor }) => {
          const open = expanded === name || !!term;
          const share = valid && factor ? (100 * base) / included : 0;
          const rows = units.filter(
            a =>
              !term ||
              name.toLowerCase().includes(term) ||
              a.codigo?.toLowerCase().includes(term),
          );
          return (
            <div key={name} className="border-t border-slate-100">
              <div className="grid grid-cols-[minmax(0,1fr)_7rem_5rem] items-center gap-2 px-4 py-2.5 sm:grid-cols-[minmax(0,1fr)_9rem_8rem]">
                <button
                  type="button"
                  aria-expanded={open}
                  className="flex items-center gap-2 text-left"
                  onClick={() => {
                    setQuery('');
                    setExpanded(open ? '' : name);
                    setAdding('');
                  }}>
                  <ChevronDown
                    size={16}
                    className={
                      'shrink-0 text-emerald-800 ' + (open ? '' : '-rotate-90')
                    }
                    aria-hidden
                  />
                  <span>
                    <strong>{name}</strong>
                    <span className="block text-xs text-slate-500">
                      {units.filter(a => draft.factors[a.id].factor > 0).length}{' '}
                      activos
                    </span>
                  </span>
                </button>
                <input
                  aria-label={'Peso base de ' + name}
                  className={input + ' justify-self-end'}
                  type="number"
                  disabled={busy}
                  min={0}
                  max={100}
                  step="0.01"
                  value={numeric(base)}
                  onChange={e =>
                    edit({
                      ...draft,
                      families: {
                        ...draft.families,
                        [name]: e.target.valueAsNumber,
                      },
                    })
                  }
                />
                <strong className="text-right tabular-nums text-emerald-800">
                  {valid ? pct(share) : '—'}
                </strong>
              </div>
              {open && (
                <div className="bg-slate-50/80 px-4 pb-3 sm:pl-10">
                  {rows.length > 0 && (
                    <div className="overflow-x-auto">
                      <table className="w-full text-right text-sm tabular-nums [&_th]:py-2 [&_th]:text-xs [&_th]:font-semibold [&_th]:text-slate-600 [&_td]:py-1.5 [&_td]:pl-2">
                        <thead>
                          <tr>
                            <th className="text-left">Activo</th>
                            <th>Operatividad</th>
                            <th>Peso relativo</th>
                            <th>Peso en el inmueble</th>
                          </tr>
                        </thead>
                        <tbody>
                          {rows.map(a => {
                            const f = draft.factors[a.id].factor;
                            return (
                              <tr
                                key={a.id}
                                className="border-t border-slate-200">
                                <td className="whitespace-nowrap text-left font-semibold">
                                  {a.codigo}
                                </td>
                                <td>
                                  {stale ? '—' : pct(scores.get(a.id) ?? null)}
                                </td>
                                <td>
                                  <input
                                    className={input}
                                    disabled={busy}
                                    type="number"
                                    min={0}
                                    max={1000000}
                                    step="any"
                                    aria-label={'Peso relativo de ' + a.codigo}
                                    value={numeric(f)}
                                    onChange={e =>
                                      assign(a.id, name, e.target.valueAsNumber)
                                    }
                                  />
                                </td>
                                <td className="text-emerald-900">
                                  {valid
                                    ? f
                                      ? pct((share * f) / factor, 4)
                                      : 'Excluido'
                                    : '—'}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                  {adding === name ? (
                    <div className="grid gap-2 pt-2">
                      <input
                        type="search"
                        className="rounded-lg border border-slate-300 bg-white p-2"
                        placeholder="Código del activo"
                        aria-label="Código del activo"
                        value={search}
                        onChange={e => setSearch(e.target.value)}
                      />
                      {search.trim() &&
                        available.slice(0, 8).map(a => (
                          <button
                            disabled={busy}
                            key={a.id}
                            className="text-left font-semibold text-emerald-900"
                            onClick={() => {
                              assign(a.id, name, 1);
                              setSearch('');
                              setAdding('');
                              setExpanded(name);
                              setQuery('');
                            }}>
                            + {a.codigo}
                          </button>
                        ))}
                      {search.trim() && !available.length && (
                        <span>Sin activos disponibles</span>
                      )}
                      <button
                        className="justify-self-start"
                        onClick={() => setAdding('')}>
                        Cancelar
                      </button>
                    </div>
                  ) : (
                    <button
                      disabled={busy}
                      className="mt-2 flex items-center gap-1 font-semibold text-emerald-900"
                      onClick={() => {
                        setAdding(name);
                        setSearch('');
                      }}>
                      <Plus size={15} />
                      Agregar activo
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <footer
        className={
          card + ' sticky bottom-2 flex flex-wrap items-center gap-3 p-4'
        }>
        <div className="mr-auto">
          <strong className={valid ? 'text-emerald-900' : 'text-amber-800'}>
            Peso base total · {pct(Number.isFinite(total) ? total : null)}
          </strong>
          {!valid && (
            <p role="alert" className="text-amber-800">
              {total !== 100
                ? 'Los pesos base deben sumar 100 %.'
                : 'Revisa los pesos de los activos.'}
            </p>
          )}
          {members.length !== Object.keys(draft.factors).length && (
            <p className="text-amber-800">
              Al guardar se retirarán los activos fuera de inventario.
            </p>
          )}
          {error && (
            <p role="alert" className="text-red-700">
              {error}
            </p>
          )}
          {message && <p role="status">{message}</p>}
        </div>
        {dirty && (
          <button
            disabled={busy}
            className="font-semibold text-slate-600"
            onClick={() => edit(saved)}>
            Descartar
          </button>
        )}
        <button
          disabled={busy || !valid || !dirty}
          className="rounded-lg bg-emerald-950 px-4 py-2.5 font-bold text-white disabled:opacity-50"
          onClick={() => void save()}>
          {busy ? 'Guardando…' : 'Guardar ponderaciones'}
        </button>
      </footer>
    </section>
  );
}
