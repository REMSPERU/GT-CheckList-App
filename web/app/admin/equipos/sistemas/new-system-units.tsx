import { useState, useId } from 'react';
import {
  ArrowLeft,
  Plus,
  Copy,
  Minus,
  Pencil,
  Check,
  Undo2,
  ArrowRight,
} from 'lucide-react';
import { FilterPicker } from '@/components/admin/operation-subcategory-picker';
import { Technical } from '../nuevo/_form/technical';
import { detail, type Values } from '../nuevo/_form/inventory';
import form from '../nuevo/_form/form.module.css';
import { unitCode } from './identity';
import { Unit } from './units';
import type { Asset, Data } from './studio';
import s from './studio.module.css';
import e from './system-editor.module.css';

type UnitRow = {
  level: string;
  zone: string;
  serial: string;
  overrides?: Values;
};
const empty: UnitRow = { level: '', zone: '', serial: '' };

export function NewSystemUnits({
  data,
  extra,
  outside,
  back,
  onAdd,
  inline = false,
  initialCount = 1,
}: {
  inline?: boolean;
  initialCount?: number;
  data: Data;
  extra: Asset[];
  outside: boolean;
  back: () => void;
  onAdd: (group: Asset[]) => void;
}) {
  const id = useId();
  const [includeOutdoor, include] = useState(outside && extra.length < 99);
  const [quantity, setQuantity] = useState(String(initialCount));
  const [outdoor, setOutdoor] = useState<UnitRow>(empty);
  const [outInfo, setOutInfo] = useState<Values>({});
  const [inInfo, setInInfo] = useState<Values>({});
  const [rows, setRows] = useState<UnitRow[]>([empty]);
  const [editing, edit] = useState<number | null>(null);
  const [selected, select] = useState<number[]>([]);
  const [changes, stage] = useState<Values | null>(null);
  function resize(value: string) {
    setQuantity(value);
    select([]);
    edit(null);
  }
  const max = 100 - extra.length - Number(includeOutdoor);
  const qty = Number(quantity);
  const validQty =
    quantity !== '' &&
    Number.isInteger(qty) &&
    qty >= (inline ? 1 : 0) &&
    qty <= max;
  const occupied = new Set(extra.map(a => a.code));
  function build(
    out: boolean,
    count: number,
    units: UnitRow[],
    values: Values,
  ) {
    let next = data.serials[out ? 'COND' : 'EVA'];
    const tipo = out ? 'Condensador' : 'Evaporador interior';

    const draft = Array.from({ length: count }, (_, i) => {
      while (occupied.has(unitCode(data.prefix, out, next))) next++;
      return {
        ...(units[i] ?? empty),
        code: unitCode(data.prefix, out, next++),
      };
    });
    return {
      out,
      draft,
      values: { ...values, tipo } as Values,
      assets: draft.map(({ code, level, zone, serial, overrides }): Asset => {
        const actual = { ...values, ...overrides };
        return {
          id: 'local-' + code,
          code,
          place: level,
          zone: zone.trim(),
          brand: actual.marca?.trim() || '',
          model: actual.modelo?.trim() || '',
          out,
          sys: '',
          technical: {
            ...detail('VRF', { ...actual, tipo }),
            ...(serial.trim() ? { serie: serial.trim() } : {}),
          },
        };
      }),
    };
  }
  const batches = [
    build(true, Number(includeOutdoor), [outdoor], outInfo),
    build(false, validQty ? qty : 0, rows, inInfo),
  ];
  const assets = batches.flatMap(b => b.assets);
  const different = batches[1].draft.filter(
    r => Object.keys(r.overrides ?? {}).length > 0,
  ).length;
  const active = editing === null ? undefined : batches[1].draft[editing];
  const shared: Values = { ...inInfo, tipo: 'Evaporador interior' };
  const mixed = new Set<string>();
  if (changes) {
    const records = selected.map(i => ({ ...shared, ...rows[i]?.overrides }));
    for (const key of new Set(records.flatMap(record => Object.keys(record)))) {
      const first = records[0][key] ?? '';
      if (records.some(record => (record[key] ?? '') !== first)) {
        shared[key] = '';
        if (!(key in changes)) mixed.add(key);
      } else shared[key] = first;
    }
  }
  function finishGroup() {
    stage(null);
    select([]);
  }
  function applyGroup(reset = false) {
    if (!changes) return;
    setRows(current => {
      const copy = current.slice();
      for (const i of selected) {
        const row = copy[i] ?? empty;
        const delta = { ...row.overrides };
        for (const [key, value] of Object.entries(changes)) {
          if (value === (inInfo[key] ?? '')) delete delta[key];
          else delta[key] = value;
        }
        copy[i] = {
          ...row,
          overrides: !reset && Object.keys(delta).length ? delta : undefined,
        };
      }
      return copy;
    });
    finishGroup();
  }
  const invalid = assets.find(
    a =>
      (a.technical?.capacidad !== undefined &&
        !a.technical.unidad_enfriamiento) ||
      ['voltaje', 'capacidad', 'caudal_aire'].some(
        key => Number(a.technical?.[key]) < 0,
      ) ||
      (a.technical?.cantidad_compresor !== undefined &&
        (!Number.isInteger(a.technical.cantidad_compresor) ||
          Number(a.technical.cantidad_compresor) < 1)),
  );
  const complete = !invalid;
  const missingUnit = !!changes?.cool && !(changes.coldUnit ?? shared.coldUnit);
  const ready =
    !changes &&
    complete &&
    (!inline || (includeOutdoor && qty > 0)) &&
    validQty &&
    assets.length > 0 &&
    assets.every(a => a.place) &&
    !!data.prefix;
  const patch = (i: number, change: Partial<UnitRow>) =>
    setRows(current => {
      const copy = current.slice();
      copy[i] = { ...(current[i] ?? empty), ...change };
      return copy;
    });
  const brands = Array.from(
    new Set(data.units.map(a => a.brand).filter(Boolean)),
  ).sort();
  return (
    <>
      <form
        id={id}
        className={e.unitForm}
        onKeyDownCapture={event => {
          if (
            event.key === 'Escape' &&
            event.currentTarget.querySelector('[role="listbox"]')
          )
            event.preventDefault();
        }}
        onSubmit={event => {
          event.preventDefault();
          if (ready) onAdd(assets);
        }}>
        <div className={e.unitToolbar}>
          {inline ? (
            <strong className={e.fixedOutdoor}>
              <Unit outside />1 condensador
            </strong>
          ) : (
            outside && (
              <button
                type="button"
                className={e.outToggle}
                aria-pressed={includeOutdoor}
                disabled={
                  !!changes || (!includeOutdoor && (max === qty || max < 1))
                }
                onClick={() => include(!includeOutdoor)}>
                <Unit outside /> Condensador{' '}
                {includeOutdoor ? <Minus size={15} /> : <Plus size={15} />}
              </button>
            )
          )}
          <div className={e.counter}>
            <Unit outside={false} />
            <label htmlFor={id + '-qty'}>Evaporadores</label>
            <button
              type="button"
              aria-label="Quitar un evaporador"
              disabled={!!changes || qty <= (inline ? 1 : 0)}
              onClick={() => resize(String(qty - 1))}>
              <Minus size={14} />
            </button>
            <input
              id={id + '-qty'}
              required
              disabled={!!changes}
              inputMode="numeric"
              value={quantity}
              onChange={event => {
                if (/^\d{0,3}$/.test(event.target.value))
                  resize(event.target.value);
              }}
            />
            <button
              type="button"
              aria-label="Añadir un evaporador"
              disabled={!!changes || qty >= max}
              onClick={() => resize(String(qty + 1))}>
              <Plus size={14} />
            </button>
          </div>
          {!validQty && (
            <span className={s.warning}>
              Elige de {inline ? 1 : 0} a {max} evaporadores.
            </span>
          )}
        </div>
        {batches.map(
          ({ out, draft, values }) =>
            draft.length > 0 && (
              <section className={e.batch} key={String(out)}>
                <div className={e.batchTitle}>
                  <h3>
                    {out
                      ? 'Condensador'
                      : draft.length === 1
                        ? 'Evaporador'
                        : 'Evaporadores · ' + draft.length}
                  </h3>
                  {draft.length > 1 && (
                    <button
                      className={e.copy}
                      type="button"
                      disabled={!draft[0].level}
                      onClick={() => {
                        const { level, zone } = draft[0];
                        setRows(current =>
                          Array.from(
                            { length: Math.max(current.length, draft.length) },
                            (_, i) =>
                              i >= draft.length
                                ? current[i]
                                : { ...(current[i] ?? empty), level, zone },
                          ),
                        );
                      }}>
                      <Copy size={14} />
                      Copiar primera ubicación
                    </button>
                  )}
                </div>
                <div className={e.techHeading}>
                  {out || (draft.length === 1 && !different)
                    ? 'Ficha técnica'
                    : 'Ficha común'}
                  {!out && (different > 0 || draft.length > 1) && (
                    <small>
                      {draft.length - different} de {draft.length} evaporadores
                      {different > 0 ? ' · ' + different + ' con ajustes' : ''}
                    </small>
                  )}
                </div>
                <div className={form.root + ' ' + e.technical}>
                  <Technical
                    type="VRF"
                    values={values}
                    set={out ? setOutInfo : setInInfo}
                    brands={brands}
                  />
                </div>
                {!out && draft.length > 1 && (
                  <>
                    <div className={e.bulk}>
                      <label>
                        <input
                          type="checkbox"
                          aria-label="Seleccionar todos los evaporadores"
                          checked={selected.length === draft.length}
                          ref={el => {
                            if (el)
                              el.indeterminate =
                                selected.length > 0 &&
                                selected.length < draft.length;
                          }}
                          disabled={!!changes}
                          onChange={() => {
                            edit(null);
                            select(
                              selected.length ? [] : draft.map((_, i) => i),
                            );
                          }}
                        />
                        {selected.length
                          ? selected.length === 1
                            ? '1 seleccionado'
                            : selected.length + ' seleccionados'
                          : 'Seleccionar todos'}
                      </label>
                      {!changes && selected.length > 0 && (
                        <button type="button" onClick={() => stage({})}>
                          <Pencil size={14} />
                          Editar ficha{selected.length > 1 ? ' en grupo' : ''}
                        </button>
                      )}
                      {changes && (
                        <button type="button" onClick={() => stage(null)}>
                          Cancelar
                        </button>
                      )}
                    </div>
                    {changes && (
                      <div className={e.bulkPanel}>
                        <div className={e.batchTitle}>
                          <strong>
                            {selected.length === 1
                              ? draft[selected[0]].code
                              : 'Ficha de ' + selected.length + ' evaporadores'}
                          </strong>
                          {selected.length > 1 && (
                            <small
                              className={e.codes}
                              title={selected
                                .map(i => draft[i].code)
                                .join(', ')}>
                              {selected
                                .slice(0, 4)
                                .map(i => draft[i].code.split('-').pop())
                                .join(' · ')}
                              {selected.length > 4 &&
                                ' +' + (selected.length - 4)}
                            </small>
                          )}
                          <button
                            type="button"
                            className={e.copy}
                            disabled={!selected.some(i => rows[i]?.overrides)}
                            onClick={() => applyGroup(true)}>
                            <Undo2 size={14} />
                            Usar ficha común
                          </button>
                        </div>
                        <div className={form.root + ' ' + e.technical}>
                          <Technical
                            type="VRF"
                            values={{ ...shared, ...changes }}
                            changed={changes}
                            mixed={mixed}
                            brands={brands}
                            set={next => {
                              const patch = { ...changes };
                              for (const [key, value] of Object.entries(next)) {
                                if (
                                  value !== (changes[key] ?? shared[key] ?? '')
                                )
                                  patch[key] = value;
                              }
                              stage(patch);
                            }}
                          />
                        </div>
                        <button
                          type="button"
                          className={e.applyGroup}
                          disabled={!Object.keys(changes).length || missingUnit}
                          onClick={event => {
                            const invalid =
                              event.currentTarget.parentElement?.querySelector<
                                HTMLInputElement | HTMLSelectElement
                              >('input:invalid,select:invalid');
                            if (invalid) invalid.reportValidity();
                            else applyGroup();
                          }}>
                          <Check size={15} />
                          Aplicar a {selected.length}{' '}
                          {selected.length === 1
                            ? 'evaporador'
                            : 'evaporadores'}
                        </button>
                      </div>
                    )}
                  </>
                )}
                <div className={e.unitRows}>
                  {draft.map(({ code, level, zone, serial }, i) => {
                    const change = (updates: Partial<UnitRow>) =>
                      out
                        ? setOutdoor({ ...outdoor, ...updates })
                        : patch(i, updates);
                    return (
                      <div
                        key={i}
                        className={e.unitRow}
                        data-picked={!out && selected.includes(i)}
                        data-unit={!out}
                        data-editing={!out && active?.code === code}>
                        <div>
                          <span>Código</span>
                          <strong>
                            {!out && draft.length > 1 && (
                              <input
                                type="checkbox"
                                aria-label={'Seleccionar ' + code}
                                checked={selected.includes(i)}
                                disabled={!!changes}
                                onChange={() => {
                                  edit(null);
                                  select(current =>
                                    current.includes(i)
                                      ? current.filter(n => n !== i)
                                      : [...current, i],
                                  );
                                }}
                              />
                            )}
                            {code}
                          </strong>
                        </div>
                        <div>
                          <span>
                            Nivel <b className={form.required}>*</b>
                          </span>
                          <FilterPicker
                            label={'Nivel ' + code}
                            className={e.place}
                            options={data.levels.map(x => ({
                              key: x.value,
                              name: x.label,
                            }))}
                            required
                            noun="nivel"
                            allLabel="Elegir nivel"
                            value={level}
                            onChange={value => change({ level: value })}
                          />
                        </div>
                        <label>
                          <span>Zona o ambiente</span>
                          <input
                            aria-label={'Zona o ambiente ' + code}
                            placeholder="Ej. Hall principal"
                            maxLength={200}
                            value={zone}
                            onChange={event =>
                              change({ zone: event.target.value })
                            }
                          />
                        </label>
                        <label>
                          <span>N.º de serie</span>
                          <input
                            aria-label={'N.º de serie ' + code}
                            maxLength={100}
                            placeholder="Según placa"
                            value={serial}
                            onChange={event =>
                              change({ serial: event.target.value })
                            }
                          />
                        </label>
                        {!out && (
                          <button
                            type="button"
                            disabled={!!changes}
                            className={e.customize}
                            aria-expanded={active?.code === code}
                            aria-label={'Editar ficha de ' + code}
                            title={
                              draft[i].overrides
                                ? 'Ficha personalizada'
                                : 'Personalizar ficha'
                            }
                            data-changed={!!draft[i].overrides}
                            onClick={() => {
                              if (active?.code === code) {
                                edit(null);
                                return;
                              }
                              select([]);
                              edit(i);
                              requestAnimationFrame(() =>
                                document
                                  .getElementById(id + '-unit')
                                  ?.scrollIntoView({
                                    block: 'nearest',
                                    behavior: window.matchMedia(
                                      '(prefers-reduced-motion: reduce)',
                                    ).matches
                                      ? 'instant'
                                      : 'smooth',
                                  }),
                              );
                            }}>
                            <Pencil size={15} />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
                {!out && active && editing !== null && (
                  <div id={id + '-unit'} className={e.individual}>
                    <div className={e.batchTitle}>
                      <strong>{active.code}</strong>
                      <button
                        className={e.copy}
                        type="button"
                        disabled={!active.overrides}
                        onClick={() =>
                          patch(editing, { overrides: undefined })
                        }>
                        <Undo2 size={14} />
                        Usar ficha común
                      </button>
                      <button type="button" onClick={() => edit(null)}>
                        <Check size={15} />
                        Listo
                      </button>
                    </div>
                    <div className={form.root + ' ' + e.technical}>
                      <Technical
                        type="VRF"
                        values={{ ...values, ...active.overrides }}
                        brands={brands}
                        changed={active.overrides}
                        set={next => {
                          const delta: Values = {};
                          for (const key of new Set([
                            ...Object.keys(next),
                            ...Object.keys(values),
                          ])) {
                            if ((next[key] ?? '') !== (values[key] ?? ''))
                              delta[key] = next[key] ?? '';
                          }
                          patch(editing, {
                            overrides: Object.keys(delta).length
                              ? delta
                              : undefined,
                          });
                        }}
                      />
                    </div>
                  </div>
                )}
              </section>
            ),
        )}
        {invalid && (
          <p role="alert" className={form.warning}>
            Revisa la ficha técnica de {invalid.code}
            {invalid.technical?.capacidad !== undefined &&
            !invalid.technical.unidad_enfriamiento
              ? ' · Falta la unidad de capacidad'
              : ''}
          </p>
        )}
      </form>
      {inline ? (
        <footer className={form.bottom}>
          <small>
            {assets.length} activos
            {different ? ' · ' + different + ' con ajustes' : ''}
          </small>
          <button type="submit" form={id} disabled={!ready}>
            Revisar <ArrowRight size={15} />
          </button>
        </footer>
      ) : (
        <footer>
          <button type="button" onClick={back}>
            <ArrowLeft size={14} />
            Volver al sistema
          </button>
          <button
            className={s.primary}
            disabled={!ready}
            type="submit"
            form={id}>
            <Plus size={15} />
            Añadir{' '}
            {validQty && assets.length > 1
              ? assets.length + ' activos'
              : 'al sistema'}
          </button>
        </footer>
      )}
    </>
  );
}
