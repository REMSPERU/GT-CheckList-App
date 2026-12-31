'use client';
import { Parts, groups } from './parts';
import { HvacBrand } from './hvac-brand';
import { HVAC_TYPES, yearField } from './catalog';
import { useState } from 'react';
import { FilterPicker } from '@/components/admin/operation-subcategory-picker';
import {
  identifier,
  fields,
  fromAsset,
  applyEdits,
  type Values,
} from './inventory';
import s from './form.module.css';
export function Technical({
  type,
  values,
  set,
  brands = [],
  initial,
  changed,
  mixed,
  children,
}: {
  type: string;
  values: Values;
  set: (v: Values) => void;
  brands?: string[];
  initial?: Values;
  changed?: Values;
  mixed?: Set<string>;
  children?: React.ReactNode;
}) {
  const currentYear = Number(
    new Intl.DateTimeFormat('es-PE', {
      year: 'numeric',
      timeZone: 'America/Lima',
    }).format(new Date()),
  );
  const years = Array.from({ length: currentYear - 1899 }, (_, i) =>
    String(currentYear - i),
  );
  const update = (key: string, value: string) =>
    set({
      ...values,
      ...(key === 'tipo' ? { sub_tipo: '' } : {}),
      [key]: value,
    });
  return (
    <div className={s.grid}>
      {fields(type, values)
        .filter(
          f =>
            initial ||
            (f.key !== identifier(type)?.key &&
              !(type === 'VRF' && f.key === 'tipo')),
        )
        .map(
          ({
            key,
            label,
            options,
            unit,
            numeric,
            example,
            names,
            required,
          }) => {
            const name =
              key === 'marca' ||
              key === 'driveBrand' ||
              key.startsWith('marca_') ||
              key.endsWith('_marca');
            const year = yearField(key);
            const needsUnit =
              !!unit &&
              !!options &&
              (!mixed?.has(unit) || !!(changed && key in changed)) &&
              !!values[key] &&
              (!initial || initial[key] !== values[key] || !!initial[unit]);
            return (
              <div
                key={key}
                className={s.control}
                data-changed={
                  !!changed && (key in changed || (!!unit && unit in changed))
                }>
                <span>
                  {label}
                  {(required ||
                    needsUnit ||
                    (type === 'VRF' && key === 'tipo')) && (
                    <b className={s.required}> *</b>
                  )}
                </span>
                {name && HVAC_TYPES.has(type) ? (
                  <HvacBrand
                    label={label}
                    value={values[key] ?? ''}
                    mixed={mixed?.has(key)}
                    onChange={v => update(key, v)}
                  />
                ) : name || year ? (
                  <FilterPicker
                    className={s.fieldPicker}
                    label={label}
                    noun={year ? 'año' : 'marca'}
                    allowCustom={name}
                    allLabel={
                      mixed?.has(key)
                        ? 'Varios valores'
                        : year
                          ? 'Elegir año'
                          : 'Elegir o escribir'
                    }
                    value={values[key] ?? ''}
                    onChange={v => update(key, v)}
                    options={Array.from(
                      new Set(
                        [...(year ? years : brands), values[key]].filter(
                          Boolean,
                        ),
                      ),
                    ).map(v => ({ key: v, name: v }))}
                  />
                ) : options && !unit ? (
                  <FilterPicker
                    className={s.fieldPicker}
                    label={label}
                    noun={label.toLowerCase()}
                    required={required}
                    searchable={!required && options.length > 8}
                    allLabel={
                      mixed?.has(key)
                        ? 'Varios valores'
                        : required
                          ? 'Seleccionar'
                          : 'Sin confirmar'
                    }
                    value={values[key] ?? ''}
                    onChange={v => update(key, v)}
                    options={Array.from(
                      new Set([...options, values[key]].filter(Boolean)),
                    ).map(o => ({ key: o, name: names?.[o] ?? o }))}
                  />
                ) : (
                  <div className={s.combo}>
                    <input
                      aria-label={label}
                      placeholder={
                        mixed?.has(key)
                          ? 'Varios valores'
                          : (example ??
                            (numeric
                              ? '—'
                              : label.includes('Modelo')
                                ? 'Según placa'
                                : ''))
                      }
                      value={values[key] ?? ''}
                      maxLength={type === 'VRF' && !numeric ? 200 : undefined}
                      type={numeric ? 'number' : 'text'}
                      min={key === 'cantidad_compresor' ? 1 : 0}
                      step={key === 'cantidad_compresor' ? 1 : 'any'}
                      onChange={e => update(key, e.target.value)}
                    />
                    {unit &&
                      (options ? (
                        <FilterPicker
                          className={s.fieldPicker + ' ' + s.unitPicker}
                          label={'Unidad de ' + label}
                          noun="unidad"
                          required={needsUnit}
                          searchable={false}
                          value={values[unit] ?? ''}
                          onChange={v => update(unit, v)}
                          allLabel={
                            mixed?.has(unit)
                              ? 'Varias'
                              : needsUnit
                                ? 'Unidad *'
                                : 'Unidad'
                          }
                          options={options.map(o => ({ key: o, name: o }))}
                        />
                      ) : (
                        <span>{unit}</span>
                      ))}
                  </div>
                )}
              </div>
            );
          },
        )}
      {children}
    </div>
  );
}

export function EditAssetFields({
  type,
  original,
  onChange,
}: {
  type: string;
  original: Record<string, unknown>;
  onChange: (next: Record<string, unknown>) => void;
}) {
  const parsed = fromAsset({ equipment_detail: original }, type, true);
  const initial: Values = {
    ...parsed.values,
    serie: String(original.serie ?? ''),
  };
  const extra = identifier(type);
  const unit = extra?.key === 'numero_unidad';
  const [unitNumber, setUnit] = useState(String(original.numero_unidad ?? ''));
  const [parts, setParts] = useState<Record<string, unknown>>(() =>
    Object.fromEntries(
      groups(type)
        .filter(g => Array.isArray(original[g.key]))
        .map(g => [g.key, original[g.key]]),
    ),
  );
  function commit(next: Values, nested: Record<string, unknown>, num: string) {
    const d: Record<string, unknown> = {
      ...applyEdits(original, type, initial, next),
      ...nested,
    };
    if (unit && num !== String(original.numero_unidad ?? '')) {
      if (num) d.numero_unidad = Number(num);
      else delete d.numero_unidad;
    }
    onChange(d);
  }
  const [values, setValues] = useState(initial);
  const set = (next: Values) => {
    setValues(next);
    commit(next, parts, unitNumber);
  };
  return (
    <div className={s.root} style={{ padding: 0 }}>
      <label className={s.control} style={{ marginBottom: 14 }}>
        N.º de serie
        <input
          value={values.serie}
          maxLength={100}
          onChange={e => set({ ...values, serie: e.target.value })}
        />
      </label>
      {unit && (
        <label className={s.control}>
          N.º de unidad
          <input
            type="number"
            min={1}
            value={unitNumber}
            onChange={e => {
              setUnit(e.target.value);
              commit(values, parts, e.target.value);
            }}
          />
        </label>
      )}
      {parsed.warnings
        .filter(w => !values[w.key])
        .map(w => (
          <p key={w.key} className={s.warning}>
            {w.message}
          </p>
        ))}
      <Technical type={type} values={values} initial={initial} set={set} />
      <Parts
        type={type}
        data={parts}
        change={p => {
          setParts(p);
          commit(values, p, unitNumber);
        }}
      />
    </div>
  );
}
