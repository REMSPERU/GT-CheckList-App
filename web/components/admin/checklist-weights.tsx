'use client';

import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { getSupabaseClient } from '@/lib/supabase-browser';

interface Category {
  type_id: string;
  system_name: string;
  system_id: string;
  category: string;
  assets: number;
  assessed: number;
  score: number | null;
}
type Inputs = Record<string, string>;
interface Configuration {
  weights: Record<string, number>;
  version: number;
}

function indicator(rows: Category[], values: Inputs) {
  let total = 0,
    points = 0;
  for (const row of rows) {
    if (row.score === null) continue;
    const weight = Number(values[row.type_id] || 0);
    total += weight;
    points += weight * row.score;
  }
  if (!rows.some(row => Number(values[row.type_id]) > 0))
    return 'Sin peso asignado';
  return total > 0 ? (points / total).toFixed(1) + '%' : 'Sin evaluación';
}

const HvacSimulation = dynamic(() => import('./hvac-simulation'));

export default function ChecklistWeights({
  propertyId,
  propertyName,
}: {
  propertyId: string;
  propertyName: string;
}) {
  const [simulate, setSimulate] = useState(false);
  const [opened, setOpened] = useState(false);
  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      <div className="flex flex-wrap gap-1">
        {['Ponderaciones del inmueble', 'Simular HVAC'].map((label, i) => (
          <button
            type="button"
            key={label}
            aria-pressed={simulate === Boolean(i)}
            className="rounded-lg px-4 py-2 text-sm font-bold text-slate-600 hover:bg-slate-100 aria-pressed:bg-emerald-950 aria-pressed:text-white"
            onClick={() => {
              if (i) setOpened(true);
              setSimulate(Boolean(i));
            }}>
            {label}
          </button>
        ))}
      </div>
      <div hidden={simulate}>
        <PropertyWeights key={propertyId} propertyId={propertyId} />
      </div>
      <div hidden={!simulate}>
        {opened && (
          <HvacSimulation
            key={propertyId}
            propertyId={propertyId}
            propertyName={propertyName}
          />
        )}
      </div>
    </div>
  );
}

function PropertyWeights({ propertyId }: { propertyId: string }) {
  const [rows, setRows] = useState<Category[] | null>(null);
  const [values, setValues] = useState<Inputs>({});
  const [version, setVersion] = useState(0);
  const [configured, setConfigured] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  useEffect(() => {
    let mounted = true;
    const db = getSupabaseClient();
    async function load() {
      const [scores, config] = await Promise.all([
        db
          .from('checklist_category_scores')
          .select('*')
          .eq('property_id', propertyId)
          .order('system_name')
          .order('category'),
        db
          .from('checklist_weights')
          .select('weights,version')
          .eq('property_id', propertyId)
          .maybeSingle<Configuration>(),
      ]);
      if (scores.error || config.error) throw scores.error || config.error;
      if (!mounted) return;
      const weights = config.data?.weights ?? {};
      setRows(scores.data);
      setConfigured(Object.keys(weights).length > 0);
      setValues(
        Object.fromEntries(
          Object.entries(weights).map(([k, v]) => [k, String(v)]),
        ),
      );
      setVersion(config.data?.version ?? 0);
    }
    void load().catch(() => {
      if (mounted) setError('No se pudieron cargar las ponderaciones.');
    });
    return () => {
      mounted = false;
    };
  }, [propertyId]);

  if (!rows) return <p role="status">{error || 'Cargando categorías…'}</p>;
  if (!rows.length)
    return <p>No hay categorías con activos en este inmueble.</p>;
  const groups = new Map<string, Category[]>();
  const weights: Record<string, number> = {};
  for (const row of rows) {
    const group = groups.get(row.system_id) ?? [];
    group.push(row);
    groups.set(row.system_id, group);
    weights[row.type_id] = Number(values[row.type_id] || 0);
  }
  const total = Object.values(weights).reduce(
    (a, v) => a + Math.round(v * 100),
    0,
  );
  const evaluatedWeight = rows.reduce(
    (sum, row) => sum + (row.score === null ? 0 : weights[row.type_id]),
    0,
  );
  const valid =
    total === 10000 &&
    Object.values(weights).every(
      v => v >= 0 && v <= 100 && Number(v.toFixed(2)) === v,
    );
  async function save(reset: boolean) {
    if (busy || (!reset && !valid)) return;
    if (
      reset &&
      !window.confirm('¿Volver al cálculo por defecto de climatización?')
    )
      return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const { data, error } = await getSupabaseClient().rpc(
        'set_checklist_weights',
        {
          p_property: propertyId,
          p_version: version,
          p_weights: reset ? {} : weights,
        },
      );
      if (error) throw error;
      setVersion(data);
      setConfigured(!reset);
      if (reset) setValues({});
      setMessage(
        reset
          ? 'Se restableció el cálculo de climatización.'
          : 'Ponderaciones guardadas.',
      );
    } catch {
      setError('No se pudo guardar. Recarga la página y revisa los pesos.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="grid gap-5 rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-800">
      <div>
        <h2 className="text-lg font-bold">Operatividad del inmueble</h2>
        <p className="mt-1 text-slate-600">
          {!configured && 'Actualmente se promedia climatización. '}Reparte el
          100% entre las categorías. Cada activo evaluado pesa lo mismo dentro
          de su categoría. Se excluyen los equipos en espera y sin evaluación.
        </p>
      </div>
      {Array.from(groups, ([id, list]) => (
        <fieldset key={id} disabled={busy} className="min-w-0">
          <legend className="mb-2 w-full rounded-lg bg-slate-50 px-3 py-2 font-bold">
            {list[0].system_name}
            <span className="float-right text-emerald-800">
              {indicator(list, values)}
            </span>
          </legend>
          {list.map(row => (
            <label
              key={row.type_id}
              className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-2 py-3">
              <span className="min-w-24 flex-1">
                <strong>{row.category}</strong>
                <span className="block text-xs text-slate-500">
                  {row.assessed} de {row.assets} evaluados
                  {valid &&
                    row.assessed > 0 &&
                    weights[row.type_id] > 0 &&
                    ' · ' +
                      Number(
                        (
                          (100 * weights[row.type_id]) /
                          evaluatedWeight /
                          row.assessed
                        ).toFixed(3),
                      ) +
                      '% por activo'}
                </span>
              </span>
              <span className="tabular-nums">
                {row.score === null ? '—' : Number(row.score).toFixed(1) + '%'}
              </span>
              <span>
                <input
                  className="w-20 rounded-lg border border-slate-300 px-2 py-2 text-right tabular-nums"
                  aria-label={'Peso de ' + row.category}
                  type="number"
                  min="0"
                  max="100"
                  step="0.01"
                  placeholder="0"
                  value={values[row.type_id] ?? ''}
                  onChange={e => {
                    setMessage('');
                    setValues({ ...values, [row.type_id]: e.target.value });
                  }}
                />{' '}
                %
              </span>
            </label>
          ))}
        </fieldset>
      ))}
      <div className="flex flex-wrap items-center gap-4">
        <div className="mr-auto" aria-live="polite">
          <strong className={valid ? 'text-emerald-800' : 'text-amber-800'}>
            Asignado {total / 100}% de 100%
          </strong>
          {valid && <p>Operatividad prevista · {indicator(rows, values)}</p>}
          {valid && evaluatedWeight > 0 && evaluatedWeight < 99.9999 && (
            <p className="text-slate-600">
              Se calcula sobre el {Number(evaluatedWeight.toFixed(2))}% que
              tiene evaluación.
            </p>
          )}
        </div>
        {configured && (
          <button
            disabled={busy}
            onClick={() => void save(true)}
            className="font-bold text-slate-600">
            Restablecer
          </button>
        )}
        <button
          disabled={!valid || busy}
          onClick={() => void save(false)}
          className="rounded-lg bg-emerald-950 px-4 py-2.5 font-bold text-white disabled:opacity-50">
          Guardar ponderaciones
        </button>
      </div>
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
    </section>
  );
}
