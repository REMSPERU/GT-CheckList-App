import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { yearField } from './catalog';
import s from './form.module.css';

type Item = Record<string, unknown>;
interface Group {
  key: string;
  title: string;
  kinds?: Record<string, string>;
  fields: string[];
  children?: Group;
  defaults?: Item;
}
const labels: Record<string, string> = {
  marca: 'Marca',
  modelo: 'Modelo',
  anio_operacion: 'Año de operación',
  ano_operacion: 'Año de operación',
  ubicacion: 'Ubicación',
  ubicacion_otro: 'Otra ubicación',
  capacidad: 'Capacidad',
  cantidad: 'Cantidad',
  unidad: 'Unidades',
  autonomia: 'Autonomía',
  tipo_bomba: 'Tipo de bomba',
  capacidad_bomba: 'Caudal',
  capacidad_motor: 'Potencia del motor',
  externo: 'Externo',
  tipo_tanque: 'Tipo de tanque',
  sub_tipo: 'Subtipo',
  tipo_respaldo: 'Respaldo',
  voltaje_salida: 'Voltaje de salida',
  id: 'Identificador',
  fases: 'Fases',
  amperaje: 'Amperaje (A)',
  suministra: 'Suministra a',
  tipo_cable: 'Tipo de cable',
  diametro_cable: 'Diámetro del cable',
  prefijo: 'Prefijo',
  codigo: 'Código',
};
const nameplate = ['marca', 'modelo', 'anio_operacion'];
const base = [...nameplate, 'ubicacion'];
const group = (
  title: string,
  kinds: Record<string, string>,
  fields: string[],
): Group => ({ key: 'subcomponentes', title, kinds, fields });
const equipment: Record<string, Group> = {
  BA: group(
    'Cisternas',
    { cisterna_desague_sumidero: 'Cisterna de desagüe o sumidero' },
    ['cantidad', 'capacidad', 'externo'],
  ),
  BBAR: group('Tramos', { tramo_ubicacion: 'Tramo' }, [
    'ubicacion',
    'ubicacion_otro',
  ]),
  BJOCK: group(
    'Tableros de control',
    { tablero_control_bomba: 'Tablero de control' },
    ['marca', 'modelo', 'ano_operacion'],
  ),
  GELEC: group(
    'Tanques de combustible',
    { tanque_combustible: 'Tanque de combustible' },
    ['tipo_tanque', 'capacidad', 'ubicacion'],
  ),
  TRAIS: group('Bancos de baterías', { banco_baterias: 'Banco de baterías' }, [
    'marca',
    'modelo',
    'autonomia',
    'ubicacion',
  ]),
  TTA: group(
    'Bancos de condensadores',
    { banco_condensador: 'Banco de condensadores' },
    ['marca', 'modelo', 'unidad', 'capacidad', 'ubicacion'],
  ),
  TANQUELE: group('Electrobombas', { electrobomba: 'Electrobomba' }, [
    ...nameplate,
    'tipo_bomba',
    'capacidad_bomba',
    'capacidad_motor',
  ]),
  SRVDC: group('Placas', { placa_dc: 'Placa DC' }, [...base, 'unidad']),
  SUBEST: group(
    'Subcomponentes',
    {
      celda: 'Celda',
      SECO: 'Transformador seco',
      ACEITE: 'Transformador en aceite',
      ups: 'UPS',
      ups_respaldo: 'UPS de respaldo',
    },
    [...base, 'capacidad', 'voltaje_salida', 'tipo_respaldo'],
  ),
  SEGPEAT: group(
    'Dispositivos',
    {
      torniquete: 'Torniquete',
      molinete_discapacitados: 'Molinete accesible',
      lectora_acceso: 'Lectora de acceso',
      sensor_seguridad: 'Sensor de seguridad',
      cerradura_electromagnetica: 'Cerradura electromagnética',
      pulsador_acceso: 'Pulsador de acceso',
      servidor_peatonal: 'Servidor peatonal',
    },
    [...base, 'cantidad', 'sub_tipo'],
  ),
};
const electrical = ['fases', 'amperaje', 'tipo_cable', 'diametro_cable'];
const panels: Group[] = [
  {
    key: 'itgs',
    title: 'Interruptores generales',
    fields: ['id', 'prefijo', 'suministra', ...electrical],
    children: {
      key: 'itms',
      title: 'Interruptores derivados',
      fields: ['id', 'suministra', ...electrical],
      defaults: { tipo: 'ITM' },
    },
  },
  {
    key: 'componentes',
    title: 'Componentes del tablero',
    kinds: {
      CONTACTOR: 'Contactor',
      MEDIDOR: 'Medidor',
      RELAY: 'Relé',
      TERMOSTATO: 'Termostato',
      TIMER: 'Temporizador',
      VENTILADOR: 'Ventilador',
    },
    fields: [],
    children: {
      key: 'items',
      title: 'Unidades',
      fields: ['codigo', 'suministra'],
    },
  },
];
export function groups(type: string) {
  return type === 'TBELEC' ? panels : equipment[type] ? [equipment[type]] : [];
}
function list(v: unknown): Item[] {
  return Array.isArray(v) ? v : [];
}
export function Parts({
  type,
  data,
  change,
  review = false,
}: {
  type: string;
  data: Item;
  change: (v: Item) => void;
  review?: boolean;
}) {
  return groups(type).map(g => {
    const rows = list(data[g.key]);
    if (review)
      return rows.length ? (
        <p key={g.key}>
          {g.title} · {rows.length}
        </p>
      ) : null;
    return (
      <Rows
        key={g.key}
        g={g}
        rows={rows}
        change={next => change({ ...data, [g.key]: next })}
      />
    );
  });
}
function Inputs({
  data,
  keys,
  change,
}: {
  data: Item;
  keys: string[];
  change: (item: Item) => void;
}) {
  return (
    <div className={s.grid}>
      {keys.map(k => {
        const year = yearField(k);
        const numeric = year || ['amperaje', 'unidad', 'cantidad'].includes(k);
        const value = String(data[k] ?? '');
        const legacy =
          numeric &&
          value !== '' &&
          (!Number.isFinite(+value) ||
            +value < 0 ||
            (year && (+value < 1900 || +value > new Date().getFullYear())));
        return (
          <label key={k} className={s.control}>
            {labels[k]}
            <input
              type={numeric && !legacy ? 'number' : 'text'}
              min={year ? 1900 : 0}
              step={k === 'amperaje' ? 'any' : 1}
              max={year ? new Date().getFullYear() : undefined}
              value={value}
              onChange={e => {
                const next = { ...data };
                const raw = e.target.value;
                if (!raw) delete next[k];
                else next[k] = numeric && !legacy ? Number(raw) : raw;
                change(next);
              }}
            />
          </label>
        );
      })}
    </div>
  );
}
function Rows({
  g,
  rows,
  change,
}: {
  g: Group;
  rows: Item[];
  change: (r: Item[]) => void;
}) {
  const options = Object.entries(g.kinds ?? {});
  const [kind, select] = useState(options[0]?.[0] ?? '');
  return (
    <section className={s.parts}>
      <div className={s.heading}>
        <h3>
          {g.title}
          {rows.length ? ' · ' + rows.length : ''}
        </h3>
        <div>
          {options.length > 1 && (
            <select
              aria-label={'Tipo · ' + g.title}
              value={kind}
              onChange={e => select(e.target.value)}>
              {options.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            className={s.reference}
            aria-label={'Añadir · ' + g.title}
            onClick={() =>
              change([
                ...rows,
                {
                  ...g.defaults,
                  ...(kind ? { tipo: kind } : {}),
                  ...(g.children ? { [g.children.key]: [] } : {}),
                },
              ])
            }>
            <Plus size={14} />
            Añadir
          </button>
        </div>
      </div>
      {rows.map((r, i) => {
        const patch = (item: Item) =>
          change(rows.map((row, j) => (i === j ? item : row)));
        const title =
          g.kinds?.[String(r.tipo)] ??
          String(r.tipo ?? (g.key === 'items' ? 'Unidad' : 'Interruptor'));
        const differential = (r.diferencial ?? {}) as Item;
        return (
          <div key={i} className={s.part}>
            <div className={s.heading}>
              <b>
                {title} · {i + 1}
              </b>
              <button
                type="button"
                className={s.link}
                aria-label={'Quitar ' + title + ' ' + (i + 1)}
                onClick={() => change(rows.filter((_, j) => i !== j))}>
                <Trash2 size={14} />
                Quitar
              </button>
            </div>
            {g.fields.length > 0 && (
              <Inputs data={r} keys={g.fields} change={patch} />
            )}
            {g.key === 'itms' && (
              <>
                <label className={s.control}>
                  Diferencial
                  <select
                    aria-label="Diferencial"
                    value={String(differential.existe ?? '')}
                    onChange={e =>
                      patch({
                        ...r,
                        diferencial: e.target.value
                          ? {
                              ...(e.target.value === 'true'
                                ? differential
                                : {}),
                              existe: e.target.value === 'true',
                            }
                          : undefined,
                      })
                    }>
                    <option value="">Sin confirmar</option>
                    <option value="true">Sí</option>
                    <option value="false">No</option>
                  </select>
                </label>
                {differential.existe === true && (
                  <Inputs
                    data={differential}
                    keys={electrical}
                    change={d => patch({ ...r, diferencial: d })}
                  />
                )}
              </>
            )}
            {g.children && (
              <Rows
                g={g.children}
                rows={list(r[g.children.key])}
                change={items => patch({ ...r, [g.children!.key]: items })}
              />
            )}
          </div>
        );
      })}
    </section>
  );
}
