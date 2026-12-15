'use client';

import { useMemo, useState } from 'react';
import { AlertTriangle, FileSpreadsheet, RotateCcw } from 'lucide-react';

import {
  calculateHvac,
  states,
  type Scenario,
  type State,
} from '@/lib/hvac-simulation';
import { readHvac } from '@/lib/read-hvac';
import { applyChecklists, type Reading } from '@/lib/hvac-checklist-states';
import { getSupabaseClient } from '@/lib/supabase-browser';

const control =
  'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-sm font-bold text-emerald-900 hover:bg-emerald-50 disabled:opacity-50';
const card =
  'min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm';
const table =
  'w-full border-collapse text-left text-sm tabular-nums [&_th]:sticky [&_th]:top-0 [&_th]:bg-slate-50 [&_th]:px-4 [&_th]:py-3 [&_th]:text-xs [&_td]:px-4 [&_td]:py-2.5 [&_tr]:border-b [&_tr]:border-slate-100';
const tabs = ['Servicios', 'Demanda y respaldo', 'Pesos', 'Equipos'] as const;
type Tab = (typeof tabs)[number];
const pct = (n: number | null) =>
  n === null ? '—' : (n * 100).toFixed(2) + ' %';
const stateLabel = (s: State) => (s === 'Stand by' ? 'Stand by verificado' : s);

export default function HvacSimulation({
  propertyId,
  propertyName,
}: {
  propertyId: string;
  propertyName: string;
}) {
  const [source, setSource] = useState<Scenario>();
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [revision, setRevision] = useState(0);
  async function open(file: File) {
    setLoading(true);
    setError('');
    try {
      const data = await readHvac(file, propertyName);
      setSource(data);
      setName(file.name);
      setRevision(n => n + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo leer el archivo.');
    } finally {
      setLoading(false);
    }
  }
  return (
    <section className="grid min-w-0 grid-cols-1 gap-4 text-sm text-slate-800">
      <div
        className={
          card + ' flex flex-wrap items-center justify-between gap-4 p-4'
        }>
        <div>
          <h2 className="m-0 text-lg font-bold">Simulación HVAC</h2>
          <p className="mt-1 text-slate-600">
            El archivo se procesa en este navegador. La simulación no cambia el
            indicador publicado.
          </p>
          {name && (
            <p className="mt-1 break-all text-xs text-slate-500">{name}</p>
          )}
        </div>
        <label
          className={
            control +
            ' cursor-pointer focus-within:ring-2 focus-within:ring-teal-500'
          }>
          <FileSpreadsheet size={16} aria-hidden />
          {loading ? 'Leyendo…' : source ? 'Cambiar Excel' : 'Cargar Excel'}
          <input
            type="file"
            accept=".xlsx"
            disabled={loading}
            className="sr-only"
            onChange={e => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void open(file);
            }}
          />
        </label>
        {error && (
          <p role="alert" className="w-full text-rose-800">
            {error}
          </p>
        )}
      </div>
      {source && (
        <Simulation key={revision} source={source} propertyId={propertyId} />
      )}
    </section>
  );
}

function Simulation({
  source,
  propertyId,
}: {
  source: Scenario;
  propertyId: string;
}) {
  const [model, setModel] = useState(source);
  const [tab, setTab] = useState<Tab>('Servicios');
  const [busy, setBusy] = useState(false);
  const [fromGema, setFromGema] = useState(false);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('');
  const [search, setSearch] = useState('');
  const report = useMemo(() => calculateHvac(model), [model]);
  const excluded = model.units.length - report.count;
  function changeState(code: string, state: State) {
    setModel(old => ({
      ...old,
      units: old.units.map(u =>
        u.code === code ? { ...u, state, note: 'Ajuste manual' } : u,
      ),
    }));
  }
  function list(status: string, term = '') {
    setFilter(status);
    setSearch(term);
    setTab('Equipos');
  }
  async function useReadings() {
    setBusy(true);
    setError('');
    try {
      const { data, error } = await getSupabaseClient().rpc(
        'get_hvac_simulation_states',
        { p_property: propertyId },
      );
      if (error || !Array.isArray(data)) throw error;
      const units = applyChecklists(source.units, data as Reading[]);
      setModel(old => ({ ...old, units }));
      setFromGema(true);
      list(
        units.some(u => u.factor && u.state === 'Pendiente') ? 'Pendiente' : '',
      );
    } catch {
      setError(
        'No se pudieron consultar los checklists. Se conserva la simulación anterior.',
      );
    } finally {
      setBusy(false);
    }
  }
  const visible = model.units.filter(u => {
    if (
      filter === 'Excluido'
        ? !!u.factor
        : !u.factor || (filter && u.state !== filter)
    )
      return false;
    return [u.code, u.family, u.stage, u.note]
      .join(' ')
      .toLowerCase()
      .includes(search.trim().toLowerCase());
  });
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <strong className="mr-auto">
          {fromGema
            ? 'Estados de partida · últimos checklists'
            : 'Estados de partida · Excel'}
        </strong>
        <button
          type="button"
          className={control}
          disabled={busy}
          onClick={useReadings}>
          {busy ? 'Consultando…' : 'Usar últimos checklists'}
        </button>
        <button
          type="button"
          className={control}
          disabled={busy}
          onClick={() => {
            setModel(source);
            setFromGema(false);
            setTab('Servicios');
            setFilter('');
            setSearch('');
            setError('');
          }}>
          <RotateCcw size={15} aria-hidden />
          Restablecer Excel
        </button>
      </div>
      {error && (
        <p role="alert" className="text-rose-800">
          {error}
        </p>
      )}
      <div className="grid min-w-0 grid-cols-2 gap-3 lg:grid-cols-4">
        <div
          className="col-span-2 flex items-center justify-between gap-2 rounded-2xl bg-emerald-950 p-4 text-white lg:col-span-1"
          aria-live="polite">
          <div>
            <p className="text-xs font-bold text-teal-100">
              Operación simulada
            </p>
            <strong className="text-2xl tabular-nums">
              {report.score === null ? 'Pendiente' : pct(report.score)}
            </strong>
          </div>
        </div>
        {[
          { value: report.count, label: 'Incluidos', status: '' },
          { value: report.pending, label: 'Pendientes', status: 'Pendiente' },
          { value: excluded, label: 'Excluidos', status: 'Excluido' },
        ].map(item => (
          <button
            key={item.label}
            type="button"
            onClick={() => list(item.status)}
            className={card + ' p-4 text-left hover:border-emerald-600'}>
            <span className="block text-xs font-bold text-slate-500">
              {item.label}
            </span>
            <strong className="text-xl tabular-nums">{item.value}</strong>
          </button>
        ))}
      </div>
      {report.critical.length > 0 && (
        <div
          role="status"
          className="flex flex-wrap items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-rose-900">
          <AlertTriangle size={17} aria-hidden />
          <strong>Revisar equipos críticos</strong>
          {report.critical.map(u => (
            <button
              type="button"
              key={u.code}
              onClick={() => list('', u.code)}
              className="underline">
              {u.code}
            </button>
          ))}
        </div>
      )}
      {!report.usable && (
        <button
          type="button"
          onClick={() => setTab('Pesos')}
          className="rounded-lg bg-amber-50 p-3 text-left text-amber-900">
          Los pesos base deben sumar 100 % y asignar peso a equipos incluidos.
        </button>
      )}
      {report.details.some(d => d.coverage === null) && (
        <button
          type="button"
          onClick={() => setTab('Demanda y respaldo')}
          className="rounded-lg bg-amber-50 p-3 text-left text-amber-900">
          Revisar etapas pendientes ·{' '}
          {report.details
            .filter(d => d.coverage === null)
            .map(d => d.name)
            .join(', ')}
        </button>
      )}
      <div className={card}>
        <div className="flex flex-wrap gap-1 border-b border-slate-200 px-3 pt-2">
          {tabs.map(t => (
            <button
              type="button"
              key={t}
              aria-pressed={tab === t}
              onClick={() => {
                setTab(t);
                setFilter('');
                setSearch('');
              }}
              className="border-b-2 border-transparent px-3 py-2.5 font-bold text-slate-500 aria-pressed:border-emerald-800 aria-pressed:text-emerald-900">
              {t}
            </button>
          ))}
        </div>
        {tab === 'Equipos' && (
          <div className="flex flex-wrap items-center gap-2 p-3">
            <input
              type="search"
              className="min-h-10 min-w-0 flex-1 rounded-lg border border-slate-200 px-3"
              aria-label="Buscar equipo"
              placeholder="Código, familia o etapa"
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
            <select
              className={control}
              value={filter}
              aria-label="Filtrar estado"
              onChange={e => setFilter(e.target.value)}>
              <option value="">Todos los incluidos</option>
              {states.map(s => (
                <option key={s} value={s}>
                  {stateLabel(s)}
                </option>
              ))}
              <option>Excluido</option>
            </select>
            <span>{visible.length} equipos</span>
          </div>
        )}
        {tab === 'Pesos' && (
          <p className="p-3">
            Total base{' '}
            <strong>
              {Number.isFinite(report.base)
                ? Number(report.base.toFixed(6)) + ' %'
                : '—'}
            </strong>{' '}
            · El peso se reparte entre las familias con equipos incluidos.
          </p>
        )}
        {tab === 'Demanda y respaldo' && (
          <p className="p-3">
            La etapa con menor cobertura limita el circuito. La impulsión
            secundaria se comparte según la demanda de frío.
          </p>
        )}
        <div className="max-h-[32rem] overflow-auto">
          {tab === 'Servicios' ? (
            <table className={table}>
              <thead>
                <tr>
                  <th>Servicio</th>
                  <th>Peso</th>
                  <th>Cobertura</th>
                  <th>Aporte</th>
                  <th>Etapa limitante</th>
                </tr>
              </thead>
              <tbody>
                {report.services.map(s => (
                  <tr key={s.name}>
                    <td className="font-bold">{s.name}</td>
                    <td>{pct(s.weight)}</td>
                    <td
                      className={
                        s.coverage === 1
                          ? 'text-emerald-800'
                          : 'font-bold text-amber-800'
                      }>
                      {s.coverage === null ? 'Pendiente' : pct(s.coverage)}
                    </td>
                    <td>{pct(s.contribution)}</td>
                    <td>
                      {s.limitedBy.length
                        ? s.limitedBy.map(name => (
                            <button
                              key={name}
                              type="button"
                              onClick={() => list('', name)}
                              className="mr-2 text-emerald-800 underline">
                              {name}
                            </button>
                          ))
                        : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : tab === 'Demanda y respaldo' ? (
            <table className={table}>
              <thead>
                <tr>
                  <th>Etapa</th>
                  <th>Unidad</th>
                  <th>Requerido</th>
                  <th>Disponible</th>
                  <th>Cobertura</th>
                  <th>Respaldo</th>
                </tr>
              </thead>
              <tbody>
                {report.details.map((d, i) => (
                  <tr key={d.name}>
                    <td>
                      <button
                        type="button"
                        onClick={() => list('', d.name)}
                        className="text-left font-bold text-emerald-800 hover:underline">
                        {d.name}
                      </button>
                    </td>
                    <td>{d.unit}</td>
                    <td>
                      {model.stages[i].demand === null ? (
                        d.demand
                      ) : (
                        <Numeric
                          label={'Demanda de ' + d.name}
                          value={d.demand}
                          integer={d.unit === 'equipos'}
                          change={demand =>
                            setModel(old => ({
                              ...old,
                              stages: old.stages.map(s =>
                                s.name === d.name ? { ...s, demand } : s,
                              ),
                            }))
                          }
                        />
                      )}
                    </td>
                    <td>{d.available}</td>
                    <td>{pct(d.coverage)}</td>
                    <td
                      className={
                        d.coverage !== 1 || d.backup === 'Respaldo perdido'
                          ? 'font-bold text-amber-800'
                          : 'text-emerald-800'
                      }>
                      {d.backup}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : tab === 'Pesos' ? (
            <table className={table}>
              <thead>
                <tr>
                  <th>Familia</th>
                  <th>Peso base (%)</th>
                  <th>Incluidos</th>
                  <th>Peso ajustado</th>
                  <th>Reparto</th>
                </tr>
              </thead>
              <tbody>
                {report.families.map(f => (
                  <tr key={f.name}>
                    <td className="font-bold">{f.name}</td>
                    <td>
                      <Numeric
                        label={'Peso de ' + f.name}
                        value={f.percent}
                        percent
                        change={percent =>
                          setModel(old => ({
                            ...old,
                            weights: old.weights.map(w =>
                              w.name === f.name ? { ...w, percent } : w,
                            ),
                          }))
                        }
                      />
                    </td>
                    <td>{f.count}</td>
                    <td>{pct(f.share)}</td>
                    <td>
                      {f.name === 'Chillers' ? 'Capacidad en TR' : 'Por equipo'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <table className={table}>
              <thead>
                <tr>
                  <th>Activo</th>
                  <th>Etapa</th>
                  <th>Factor</th>
                  <th>Peso</th>
                  <th>Estado simulado</th>
                  <th>Referencia</th>
                </tr>
              </thead>
              <tbody>
                {visible.map(u => (
                  <tr key={u.code}>
                    <td className="whitespace-nowrap font-bold">{u.code}</td>
                    <td>{u.stage}</td>
                    <td>{u.factor}</td>
                    <td>
                      {u.factor
                        ? pct(report.allocations.get(u.code) ?? null)
                        : '—'}
                    </td>
                    <td>
                      {u.factor ? (
                        <select
                          className={control}
                          disabled={busy}
                          aria-label={'Estado de ' + u.code}
                          value={u.state}
                          onChange={e =>
                            changeState(u.code, e.target.value as State)
                          }>
                          {states.map(s => (
                            <option key={s} value={s}>
                              {stateLabel(s)}
                            </option>
                          ))}
                        </select>
                      ) : (
                        'Excluido'
                      )}
                    </td>
                    <td className="text-xs text-slate-600">{u.note || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </>
  );
}

function Numeric({
  value,
  change,
  label,
  percent,
  integer,
}: {
  value: number;
  change: (n: number) => void;
  label: string;
  percent?: boolean;
  integer?: boolean;
}) {
  return (
    <input
      type="number"
      className="w-24 rounded-lg border border-slate-300 px-2 py-2 text-right tabular-nums invalid:border-amber-600"
      aria-label={label}
      min={percent ? 0 : integer ? 1 : 0.000001}
      max={percent ? 100 : undefined}
      required
      step={integer ? 1 : 'any'}
      value={Number.isFinite(value) ? value : ''}
      onChange={e => change(e.target.valueAsNumber)}
    />
  );
}
