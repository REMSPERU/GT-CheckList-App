'use client';

import { useState } from 'react';
import {
  type HvacPlan,
  type HvacUnit,
  isChiller,
  plantStages,
  stagesForFamily,
  validPlan,
} from '@/lib/hvac-services';
import { getSupabaseClient } from '@/lib/supabase-browser';

const field =
  'w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-right text-sm tabular-nums focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-100';
const surface =
  'rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5';

function prepare(plan: HvacPlan, units: HvacUnit[]) {
  const plant: HvacPlan['plant'] = {};
  for (const unit of units)
    if (stagesForFamily(unit.family).length) {
      plant[unit.id] = plan.plant[unit.id] ?? {
        stage: '',
        capacity: unit.family === 'Chillers' ? Number.NaN : 1,
      };
    }
  return {
    ...plan,
    plant,
    confirmed: plan.confirmed && validPlan(plan, units),
  };
}
function Amount({
  label,
  value,
  whole = false,
  change,
}: {
  label: string;
  value: number;
  whole?: boolean;
  change: (v: number) => void;
}) {
  return (
    <input
      type="number"
      className={field}
      step={whole ? 1 : 'any'}
      min={whole ? 1 : 0}
      max={1000000}
      aria-label={label}
      value={Number.isFinite(value) ? value : ''}
      onChange={e => change(e.target.valueAsNumber)}
    />
  );
}

export default function PlantSettings({
  propertyId,
  initial,
  units,
  version,
  onSaved,
}: {
  propertyId: string;
  initial: HvacPlan;
  units: HvacUnit[];
  version: number;
  onSaved: () => void;
}) {
  const [base, setBase] = useState(() => prepare(initial, units));
  const [draft, setDraft] = useState(base);
  const [current, setCurrent] = useState(version);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const changed = draft !== base;
  const plant = units.filter(u => stagesForFamily(u.family).length);
  const valid = validPlan(draft, units);
  function edit(next: HvacPlan) {
    setMessage('');
    setError('');
    setDraft({ ...next, confirmed: false });
  }
  function assign(id: string, stage: string, capacity: number) {
    edit({ ...draft, plant: { ...draft.plant, [id]: { stage, capacity } } });
  }
  async function save() {
    if (!valid || !changed || busy) return;
    setBusy(true);
    setMessage('');
    setError('');
    try {
      const { data, error } = await getSupabaseClient().rpc(
        'set_hvac_requirements',
        { p_property: propertyId, p_version: current, p_hvac: draft },
      );
      if (error?.code === '40001') {
        setError('La configuración cambió. Recarga la página para revisarla.');
        return;
      }
      if (error || typeof data !== 'number') throw error;
      setCurrent(data);
      setBase(draft);
      setMessage(
        draft.confirmed
          ? 'Demanda confirmada.'
          : 'Cambios guardados sin confirmar.',
      );
      onSaved();
    } catch {
      setError(
        'No se pudieron guardar los cambios. Revisa los valores y los activos asignados.',
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <fieldset disabled={busy} className="grid min-w-0 gap-4">
      <section className={surface}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-emerald-950">
            Demanda mínima
          </h2>
          <span
            className={
              'text-xs font-semibold ' +
              (draft.confirmed ? 'text-emerald-800' : 'text-amber-800')
            }>
            {draft.confirmed ? 'Confirmada' : 'Pendiente de confirmación'}
          </span>
        </div>
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          {['Centrífugo', 'Tornillo', 'Data', 'Secundario'].map(group => (
            <div
              className="min-w-0 rounded-xl border border-slate-200"
              key={group}>
              <h3 className="rounded-t-xl bg-slate-50 px-4 py-2.5 font-bold">
                {group === 'Secundario'
                  ? 'Impulsión secundaria compartida'
                  : group}
              </h3>
              {plantStages
                .filter(stage => stage.startsWith(group + ' · '))
                .map(stage => {
                  const capacity = plant
                    .filter(u => draft.plant[u.id]?.stage === stage)
                    .reduce((n, u) => n + (draft.plant[u.id].capacity || 0), 0);
                  const label = stage.split(' · ')[1];
                  const tr = isChiller(stage);
                  return (
                    <label
                      key={stage}
                      className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-4 py-2">
                      <span>
                        <span className="block first-letter:uppercase">
                          {label}
                        </span>
                        <span className="text-xs text-slate-500">
                          {capacity}{' '}
                          {tr
                            ? 'TR instaladas'
                            : capacity === 1
                              ? 'equipo instalado'
                              : 'equipos instalados'}
                        </span>
                      </span>
                      <span className="flex items-center gap-2">
                        <Amount
                          label={'Demanda de ' + stage}
                          whole={!tr}
                          value={draft.demand[stage]}
                          change={v =>
                            edit({
                              ...draft,
                              demand: { ...draft.demand, [stage]: v },
                            })
                          }
                        />
                        <span className="w-12 text-xs text-slate-500">
                          {tr
                            ? 'TR'
                            : draft.demand[stage] === 1
                              ? 'equipo'
                              : 'equipos'}
                        </span>
                      </span>
                    </label>
                  );
                })}
            </div>
          ))}
        </div>
      </section>
      <details className={surface} open={!valid}>
        <summary className="cursor-pointer font-bold text-emerald-950">
          Equipos de planta · {plant.length}
        </summary>
        <div className="mt-3 grid max-h-[55vh] gap-2 overflow-auto">
          {plant.map(unit => {
            const entry = draft.plant[unit.id];
            const code = unit.code ?? unit.id;
            return (
              <div
                key={unit.id}
                className="flex flex-wrap items-center gap-3 border-t border-slate-100 py-2 pr-1">
                <strong className="min-w-32">{code}</strong>
                <select
                  aria-label={'Etapa de ' + code}
                  className="min-w-0 max-w-full flex-auto basis-56 rounded-lg border border-slate-300 bg-white px-3 py-2"
                  value={entry.stage}
                  onChange={e =>
                    assign(unit.id, e.target.value, entry.capacity)
                  }>
                  <option disabled value="">
                    Elegir etapa
                  </option>
                  {stagesForFamily(unit.family).map(stage => (
                    <option key={stage}>{stage}</option>
                  ))}
                </select>
                {unit.family === 'Chillers' && (
                  <span>
                    <Amount
                      label={'Capacidad de ' + code}
                      value={entry.capacity}
                      change={v => assign(unit.id, entry.stage, v)}
                    />{' '}
                    TR
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </details>
      <div className={surface + ' grid gap-3'}>
        <label className="flex items-center gap-2 font-medium">
          <input
            className="size-4 accent-emerald-800"
            type="checkbox"
            checked={draft.confirmed}
            disabled={!valid}
            onChange={e => {
              setDraft({ ...draft, confirmed: e.target.checked });
              setMessage('');
              setError('');
            }}
          />
          Confirmo las demandas, los equipos y la impulsión compartida entre
          Centrífugo y Tornillo.
        </label>
        {!valid && (
          <p role="alert" className="text-amber-900">
            Cada etapa requiere una demanda positiva y equipos asignados. Revisa
            las capacidades y las cantidades enteras.
          </p>
        )}
        {error && (
          <p role="alert" className="text-rose-800">
            {error}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-end gap-4">
          <span role="status" className="mr-auto text-emerald-900">
            {message}
          </span>
          {changed && (
            <button
              onClick={() => {
                setDraft(base);
                setError('');
                setMessage('');
              }}>
              Descartar
            </button>
          )}
          <button
            disabled={!valid || !changed}
            className="rounded-lg bg-emerald-950 px-4 py-2.5 font-bold text-white disabled:opacity-50"
            onClick={() => void save()}>
            {busy
              ? 'Guardando…'
              : draft.confirmed
                ? 'Guardar y confirmar'
                : 'Guardar sin confirmar'}
          </button>
        </div>
      </div>
    </fieldset>
  );
}
