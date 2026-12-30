import { useState, useId } from 'react';
import { ArrowLeft, Plus, Copy } from 'lucide-react';
import { FilterPicker } from '@/components/admin/operation-subcategory-picker';
import { Technical } from '../nuevo/_form/technical';
import { detail, type Values } from '../nuevo/_form/inventory';
import form from '../nuevo/_form/form.module.css';
import { unitCode } from './identity';
import { Unit } from './units';
import type { Asset, Data } from './studio';
import s from './studio.module.css';
import e from './system-editor.module.css';

type UnitRow = { level: string; zone: string; serial: string };
const empty: UnitRow = { level: '', zone: '', serial: '' };

export function NewSystemUnits({
  data,
  extra,
  outside,
  back,
  onAdd,
}: {
  data: Data;
  extra: Asset[];
  outside: boolean;
  back: () => void;
  onAdd: (group: Asset[]) => void;
}) {
  const id = useId();
  const [out, choose] = useState(outside);
  const [quantity, setQuantity] = useState('1');
  const [rows, setRows] = useState<UnitRow[]>([empty]);
  const [values, setValues] = useState<Values>({});
  const max = out ? 1 : 100 - extra.length;
  const qty = Number(quantity);
  const validQty = Number.isInteger(qty) && qty >= 1 && qty <= max;
  const occupied = new Set(extra.map(a => a.code));
  let next = data.serials[out ? 'COND' : 'EVA'];
  const draft = Array.from({ length: validQty ? qty : 1 }, (_, i) => {
    while (occupied.has(unitCode(data.prefix, out, next))) next++;
    return { ...(rows[i] ?? empty), code: unitCode(data.prefix, out, next++) };
  });
  const patch = (i: number, change: Partial<UnitRow>) =>
    setRows(current => {
      const copy = current.slice();
      copy[i] = { ...(current[i] ?? empty), ...change };
      return copy;
    });
  const brands = Array.from(
    new Set(data.units.map(a => a.brand).filter(Boolean)),
  ).sort();
  const ready = validQty && draft.every(r => r.level) && !!data.prefix;
  function submit() {
    if (!ready) return;
    const technical = detail('VRF', {
      ...values,
      tipo: out ? 'Condensador' : 'Evaporador interior',
    });
    onAdd(
      draft.map(({ code, level, zone, serial }) => ({
        id: 'local-' + code,
        code,
        place: level,
        zone: zone.trim(),
        brand: values.marca?.trim() || '',
        model: values.modelo?.trim() || '',
        out,
        sys: '',
        technical: {
          ...technical,
          ...(serial.trim() ? { serie: serial.trim() } : {}),
        },
      })),
    );
  }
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
          submit();
        }}>
        <div className={e.unitToolbar}>
          <div className={e.kinds}>
            {[true, false].map(kind => (
              <button
                key={String(kind)}
                type="button"
                aria-pressed={kind === out}
                disabled={kind && !outside}
                onClick={() => {
                  choose(kind);
                  if (kind) setQuantity('1');
                }}>
                <Unit outside={kind} />
                {kind ? 'Condensador' : 'Evaporador'}
              </button>
            ))}
          </div>
          <label>
            Cantidad
            <input
              type="number"
              readOnly={out}
              min={1}
              max={max}
              required
              value={quantity}
              onChange={event => setQuantity(event.target.value)}
            />
          </label>
          {!validQty && (
            <span className={s.warning}>Ingresa entre 1 y {max} activos.</span>
          )}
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
        <div className={e.unitRows}>
          {draft.map(({ code, level, zone, serial }, i) => (
            <div key={i} className={e.unitRow}>
              <div>
                <span>Código</span>
                <strong>{code}</strong>
              </div>
              <div>
                <span>Nivel *</span>
                <FilterPicker
                  label={'Nivel ' + (i + 1)}
                  className={e.place}
                  options={data.levels.map(x => ({
                    key: x.value,
                    name: x.label,
                  }))}
                  required
                  noun="nivel"
                  allLabel="Elegir nivel"
                  value={level}
                  onChange={value => patch(i, { level: value })}
                />
              </div>
              <label>
                <span>Zona o ambiente</span>
                <input
                  aria-label={'Zona o ambiente ' + (i + 1)}
                  placeholder="Ej. Hall principal"
                  maxLength={200}
                  value={zone}
                  onChange={event => patch(i, { zone: event.target.value })}
                />
              </label>
              <label>
                <span>N.º de serie</span>
                <input
                  aria-label={'N.º de serie ' + (i + 1)}
                  maxLength={100}
                  placeholder="Según placa"
                  value={serial}
                  onChange={event => patch(i, { serial: event.target.value })}
                />
              </label>
            </div>
          ))}
        </div>
        <div className={e.techHeading}>
          Ficha técnica
          {draft.length > 1 && (
            <small>Común a los {draft.length} activos</small>
          )}
        </div>
        <div className={form.root + ' ' + e.technical}>
          <Technical
            type="VRF"
            values={values}
            set={setValues}
            brands={brands}
          />
        </div>
      </form>
      <footer>
        <button type="button" onClick={back}>
          <ArrowLeft size={14} />
          Volver al sistema
        </button>
        <button className={s.primary} disabled={!ready} type="submit" form={id}>
          <Plus size={15} />
          Añadir {validQty && qty > 1 ? qty + ' activos' : 'al sistema'}
        </button>
      </footer>
    </>
  );
}
