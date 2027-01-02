import { useState, useId } from 'react';
import { Technical } from '../nuevo/_form/technical';
import {
  fromAsset,
  applyEdits,
  fields,
  type Values,
} from '../nuevo/_form/inventory';
import form from '../nuevo/_form/form.module.css';
import type { Asset, Data } from '@/modules/vrv/domain/types';
import e from './system-editor.module.css';
import s from './studio.module.css';

function read(a: Asset): Values {
  return {
    ...fromAsset({ equipment_detail: a.technical ?? {} }, 'VRF', true).values,
    serie: String(a.technical?.serie ?? ''),
  };
}
export function describeSheet(a: Asset) {
  const values = read(a);
  return [
    ...fields('VRF', values)
      .filter(f => f.key !== 'tipo' && values[f.key])
      .map(f =>
        [
          values[f.key],
          f.options && f.unit
            ? values[f.unit]
            : f.unit || (f.key === 'cantidad_compresor' ? 'comp.' : ''),
        ]
          .filter(Boolean)
          .join(' '),
      ),
    values.serie && 'Serie ' + values.serie,
  ]
    .filter(Boolean)
    .join(' · ');
}
export function EditSheets({
  data,
  targets,
  apply,
  back,
}: {
  data: Data;
  targets: Asset[];
  apply: (updates: Asset[]) => void;
  back: () => void;
}) {
  const id = useId();
  const [changes, stage] = useState<Values>({});
  const records = targets.map(read);
  const warnings =
    targets.length === 1
      ? fromAsset({ equipment_detail: targets[0].technical ?? {} }, 'VRF', true)
          .warnings
      : [];
  const shared = { ...records[0] };
  const mixed = new Set<string>();
  for (const key of new Set(records.flatMap(r => Object.keys(r)))) {
    if (records.some(r => (r[key] ?? '') !== (shared[key] ?? ''))) {
      shared[key] = '';
      if (!(key in changes)) mixed.add(key);
    }
  }
  const values = { ...shared, ...changes };
  const originals = new Map(data.units.map(a => [a.id, a]));
  const error =
    (!!changes.cool && mixed.has('coldUnit')) ||
    records.some(record => {
      const after = { ...record, ...changes };
      return (
        ('cool' in changes || 'coldUnit' in changes) &&
        after.cool &&
        !after.coldUnit
      );
    })
      ? 'Indica la unidad de capacidad.'
      : '';
  const updates = targets.map((a, i) => {
    const base = originals.get(a.id) ?? a;
    const old = base.technical ?? {};
    const before = records[i];
    const after = { ...before, ...changes };
    const technical = applyEdits(a.technical ?? {}, 'VRF', before, after);
    const patch: Record<string, unknown> = {};
    for (const key of Object.keys({ ...old, ...technical })) {
      if ((old[key] ?? null) !== (technical[key] ?? null))
        patch[key] = technical[key] ?? null;
    }
    if (!Object.keys(patch).length) return base;
    const updated = {
      ...a,
      technical,
      model: after.modelo?.trim() ?? '',
      brand: after.marca?.trim() ?? '',
    };
    if (a.id.startsWith('local-')) return updated;
    const initial = read(base);
    const summary = [
      ...fields('VRF', after),
      { key: 'serie', label: 'Serie', unit: undefined },
    ]
      .filter(
        f =>
          (initial[f.key] ?? '') !== (after[f.key] ?? '') ||
          (f.unit && initial[f.unit] !== after[f.unit]),
      )
      .map(
        f =>
          f.label +
          ' · ' +
          ([
            after[f.key],
            f.unit && after[f.key] && (f.options ? after[f.unit] : f.unit),
          ]
            .filter(Boolean)
            .join(' ') || 'Sin dato'),
      );
    return {
      ...updated,
      changes: patch,
      summary,
    };
  });
  const modified = updates.some((a, i) =>
    Object.keys({ ...a.technical, ...targets[i].technical }).some(
      k => (a.technical?.[k] ?? null) !== (targets[i].technical?.[k] ?? null),
    ),
  );
  return (
    <>
      <form
        id={id}
        className={e.unitForm}
        onSubmit={ev => {
          ev.preventDefault();
          if (modified && !error) apply(updates);
        }}>
        {targets.length > 1 && (
          <div className={e.scope}>
            {targets.map(a => (
              <span key={a.id}>
                {a.code.replace(data.prefix + '-VRV-', '')}
              </span>
            ))}
          </div>
        )}
        <div className={form.root + ' ' + e.technical}>
          {warnings
            .filter(w => !values[w.key] && !(w.key in changes))
            .map(w => (
              <p key={w.key} className={form.warning}>
                {w.message}
              </p>
            ))}
          <Technical
            type="VRF"
            values={values}
            mixed={mixed}
            changed={changes}
            set={next => {
              const patch = { ...changes };
              for (const [key, value] of Object.entries(next))
                if (value !== (values[key] ?? '')) patch[key] = value;
              stage(patch);
            }}>
            {targets.length === 1 && (
              <label>
                N.º de serie
                <input
                  maxLength={100}
                  value={values.serie ?? ''}
                  onChange={ev => stage({ ...changes, serie: ev.target.value })}
                />
              </label>
            )}
          </Technical>
        </div>
        {error && <p role="alert">{error}</p>}
      </form>
      <footer>
        <button onClick={back}>Cancelar</button>
        <button
          className={s.primary}
          form={id}
          disabled={!!error || !modified}
          type="submit">
          {targets.length === 1
            ? 'Aplicar cambios'
            : 'Aplicar a ' + targets.length + ' evaporadores'}
        </button>
      </footer>
    </>
  );
}
