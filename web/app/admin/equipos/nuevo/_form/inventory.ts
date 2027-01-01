import { unitSeries } from '../../sistemas/identity';
import {
  yearField,
  HVAC_TYPES,
  catalogFields,
  readFields,
  writeFields,
  validPump,
} from './catalog';
import type { AdminPropertyRow, AdminEquipmentTypeRow } from '@/types/admin';
import { getSupabaseClient } from '@/lib/supabase-browser';
import { UBICACION_OPTIONS } from '@/lib/ubicacion';

export type Values = Record<string, string>;
export type Kind = { id: string; nombre: string; abreviatura: string };
export type Asset = {
  id: string;
  codigo: string;
  equipment_qr_labels?: { code: string }[];
  ubicacion: string;
  detalle_ubicacion: string | null;
  id_equipamento: string;
  estatus: string;
  equipment_detail: Record<string, unknown> | null;
};
export const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
export const HVAC = 'Climatización y HVAC';
export function levelsFor(
  property: Pick<AdminPropertyRow, 'floor' | 'basement'>,
  assets: Pick<Asset, 'ubicacion'>[],
) {
  const { floor, basement } = property;
  const existing = new Set(
    assets.map(a =>
      a.ubicacion
        ?.trim()
        .toUpperCase()
        .replace(/^P(\d+)$/, '$1'),
    ),
  );
  return UBICACION_OPTIONS.filter(
    o =>
      existing.has(o.value) ||
      (o.value.startsWith('-S')
        ? !basement || +o.value.slice(2) <= basement
        : !Number(o.value) || !floor || +o.value <= floor),
  );
}
export async function inventory(
  property: AdminPropertyRow,
  types: AdminEquipmentTypeRow[],
  signal: AbortSignal,
) {
  const db = getSupabaseClient();
  const kinds: Kind[] = types.map(t => ({
    id: t.id,
    nombre: t.nombre.replace('enfriamento', 'enfriamiento'),
    abreviatura: t.abreviatura?.trim().toUpperCase() ?? '',
  }));
  if (!kinds.length) throw Error('No hay tipos de activo disponibles.');
  const ids = kinds.map(t => t.id);
  const all: Asset[] = [];
  const pageSize = 500;
  const readAssets = async () => {
    for (let start = 0; ; start += pageSize) {
      const { data, error } = await db
        .from('equipos')
        .select(
          'id,codigo,equipment_qr_labels(code),ubicacion,detalle_ubicacion,id_equipamento,estatus,marca:equipment_detail->>marca,modelo:equipment_detail->>modelo,marca_motor:equipment_detail->>marca_motor,modelo_motor:equipment_detail->>modelo_motor',
        )
        .eq('id_property', property.id)
        .in('id_equipamento', ids)
        .order('codigo')
        .order('id')
        .range(start, start + pageSize - 1)
        .abortSignal(signal);
      if (error) throw error;
      all.push(
        ...data.map(
          ({ marca, modelo, marca_motor, modelo_motor, ...basic }) => ({
            ...basic,
            equipment_detail: { marca, modelo, marca_motor, modelo_motor },
          }),
        ),
      );
      if (data.length < pageSize) break;
    }
  };
  const [brands] = await Promise.all([
    db
      .from('equipamento_marca')
      .select('id_equipamento,marca(nombre)')
      .in('id_equipamento', ids)
      .abortSignal(signal),
    readAssets(),
  ]);
  if (brands.error) throw brands.error;
  const active = all.filter(
    x =>
      !['INACTIVO', 'DADO DE BAJA'].includes(
        (x.estatus ?? '').trim().toUpperCase(),
      ),
  );
  return {
    all,
    active,
    kinds,
    levels: levelsFor(property, active),
    property,
    brands: brands.data.map(b => ({
      id: b.id_equipamento,
      name: (Array.isArray(b.marca) ? b.marca[0] : b.marca)?.nombre as string,
    })),
  };
}
export type Inventory = Awaited<ReturnType<typeof inventory>>;
export type Field = {
  key: string;
  label: string;
  unit?: string;
  options?: string[];
  numeric?: boolean;
  example?: string;
  names?: Record<string, string>;
  required?: boolean;
};
const f = (
  key: string,
  label: string,
  unit?: string,
  options?: string[],
): Field => ({
  key,
  label,
  unit,
  options,
  numeric:
    !!unit ||
    key.includes('ano_') ||
    key.includes('anio_') ||
    key === 'cantidad_compresor' ||
    key === 'driveYear',
});
export const vrfKinds: Values = {
  Condensador: 'condensador',
  'Evaporador interior': 'evaporador_interior',
  'Torre VRF': 'torre_vrf',
  Placa: 'placa',
};
const power = ['HP', 'kW'];
const drive = f('drive', 'Variador de frecuencia', undefined, ['Sí', 'No']);
const volt = f('voltaje', 'Voltaje', 'V');
const motor = f('motor', 'Potencia del motor', 'unidad_motor', power);
const cold = f('cool', 'Capacidad', 'coldUnit', ['BTU/h', 'TR', 'kW']);
const gas = f('gas', 'Refrigerante');
export function fields(type: string, values: Values): Field[] {
  if (!HVAC_TYPES.has(type)) return catalogFields(type, values);
  const vent = ['VENT', 'PRE', 'JF', 'INA', 'EXM', 'EXA'].includes(type);
  const base = vent
    ? [
        f('marca_motor', 'Marca del motor'),
        f('modelo_motor', 'Modelo del motor'),
        f('anio_operacion_motor', 'Año del motor'),
      ]
    : [
        f('marca', 'Marca'),
        f('modelo', 'Modelo'),
        f('ano_operacion', 'Año de operación'),
      ];
  let extra: Field[] = [];
  if (type.startsWith('BA'))
    extra = [f('capacidad_bomba', 'Caudal', 'GPM'), motor, drive];
  else if (type.startsWith('TOE')) extra = [motor, drive];
  else if (vent)
    extra = [
      f('tipo', 'Tipo de ventilación'),
      motor,
      f('capacidad_flujo', 'Caudal con unidad'),
      drive,
    ];
  else if (type === 'CHAG' || type === 'CHAI')
    extra = [
      f('cool', 'Capacidad', 'TR'),
      volt,
      gas,
      f('tipo_compresor', 'Tipo de compresor'),
      f('cantidad_compresor', 'N.º de compresores'),
    ];
  else if (type === 'AGU')
    extra = [
      f('capacidad', 'Capacidad con unidad'),
      f('cap_tanque_salmuera', 'Tanque de salmuera', 'tankUnit', [
        'm³',
        'L',
        'gal',
      ]),
    ];
  else
    extra = [
      cold,
      volt,
      ['FACO', 'UMA'].includes(type) ? f('gas', 'Fluido o refrigerante') : gas,
    ];
  if (type === 'VRF') {
    extra = [f('tipo', 'Tipo de unidad', undefined, Object.keys(vrfKinds))];
    if (values.tipo === 'Condensador') {
      extra.push(
        cold,
        volt,
        gas,
        f('cantidad_compresor', 'N.º de compresores'),
      );
    } else if (values.tipo === 'Evaporador interior') {
      extra.push(
        cold,
        volt,
        f('caudal_aire', 'Caudal de aire', 'CFM'),
        f('formato_interior', 'Formato', undefined, [
          'Cassette',
          'Ducto',
          'Pared',
          'Piso techo',
          'Otro',
        ]),
        gas,
      );
    } else if (values.tipo === 'Torre VRF') {
      extra.push(cold, volt, drive);
    } else if (!values.tipo) extra.push(cold, volt, gas);
  }
  if (type === 'SP')
    extra.push(
      f('tipo', 'Unidad de la placa', undefined, ['Condensador', 'Evaporador']),
    );
  if (type === 'AUTO') extra.push(f('refrigerante', 'Medio de condensación'));
  if (type === 'FACO')
    extra.push(
      f('control', 'Control', undefined, ['Termostato', 'BMS', 'Ambos']),
    );
  if (extra.includes(drive) && values.drive === 'Sí')
    extra.push(
      f('driveBrand', 'Marca del variador'),
      f('driveModel', 'Modelo del variador'),
      f('drivePower', 'Potencia del variador', 'driveUnit', power),
      f('driveVoltage', 'Voltaje del variador', 'V'),
      f('driveYear', 'Año del variador'),
    );
  return [...base, ...extra];
}
export function fromAsset(
  asset: Pick<Asset, 'equipment_detail'>,
  type: string,
  edit = false,
) {
  const d = asset.equipment_detail ?? {};
  if (!HVAC_TYPES.has(type)) return readFields(d, type, edit);
  const nested = Array.isArray(d.subcomponentes)
    ? d.subcomponentes.find(c => c?.tipo === 'vdf')
    : null;
  const v = (d.vdf ?? nested ?? {}) as Record<string, unknown>;
  const conflict =
    v.tiene_vdf === false && !!(v.marca || v.modelo || v.capacidad);
  const raw: Record<string, unknown> = {
    ...d,
    tipo:
      type === 'VRF'
        ? Object.keys(vrfKinds).find(k => vrfKinds[k] === d.tipo)
        : d.tipo,
    ano_operacion: d.ano_operacion ?? d.anio_operacion,
    gas: d.tipo_refrigerante ?? d.refrigerante,
    cool: d.capacidad_enfriamiento ?? d.capacidad,
    coldUnit: d.unidad_enfriamiento,
    tankUnit: d.unidad_tanque_salmuera,
    motor: d.capacidad_motor ?? d.cap_motor,
    drive: conflict
      ? ''
      : v.tiene_vdf === true || nested
        ? 'Sí'
        : v.tiene_vdf === false
          ? 'No'
          : '',
    driveBrand: v.marca,
    driveModel: v.modelo,
    drivePower: v.capacidad,
    driveUnit: v.unidad,
    driveVoltage: v.voltaje,
    driveYear: v.anio_operacion,
  };
  const values: Values = {
    drive: String(raw.drive),
    ...(type === 'VRF' && raw.tipo ? { tipo: String(raw.tipo) } : {}),
  };
  const warnings: { key: string; message: string }[] = [];
  if (conflict)
    warnings.push({
      key: 'drive',
      message:
        'Confirma si tiene variador. La ficha de origen tiene datos contradictorios.',
    });
  for (const field of fields(type, values)) {
    const { key, label, unit, options } = field;
    let text = String(raw[key] ?? '').trim();
    // Legacy VRF plates often include the unit and a thousands separator.
    if (type === 'VRF' && key === 'cool') {
      text = text
        .replace(/^(\d{1,3})[.,](\d{3})(?=\s*BTU(?:\s*\/\s*HR?)?$)/i, '$1$2')
        .replace(/\s*BTU(?:\s*\/\s*HR?)?$/i, ' BTU/h');
    }
    if (
      !text ||
      (!edit &&
        (key.includes('ano_') ||
          key.includes('anio_') ||
          key === 'driveYear' ||
          key === 'control'))
    )
      continue;
    if (field.numeric) {
      if (
        type === 'VRF' &&
        key === 'cool' &&
        /^\d{1,3}[.,]\d{3}$/.test(text) &&
        !raw.coldUnit
      ) {
        warnings.push({
          key,
          message: 'Confirma la capacidad y la unidad en la placa.',
        });
        continue;
      }
      const match = text.match(/^(\d+(?:[.,]\d+)?)\s*(.*)$/);
      if (!match) {
        warnings.push({
          key: key,
          message: 'Revisa ' + label.toLowerCase() + ' en la placa.',
        });
        continue;
      }
      if (
        yearField(key) &&
        (!Number.isInteger(+match[1]) ||
          +match[1] < 1900 ||
          +match[1] > new Date().getFullYear())
      ) {
        warnings.push({ key, message: 'Revisa el año de la ficha original.' });
        continue;
      }
      const suffix =
        match[2] || (options ? String(raw[unit ?? ''] ?? '').trim() : '');
      if (options && unit) {
        const normalized = /^btu\s*\/\s*hr?$/i.test(suffix) ? 'BTU/h' : suffix;
        const choice = options.find(o => fold(o) === fold(normalized));
        if (choice) values[unit] = choice;
        else if (type === 'VRF' && match[2]) {
          warnings.push({
            key,
            message:
              'Revisa la capacidad original en la placa: ' + text.slice(0, 60),
          });
          continue;
        } else
          warnings.push({
            key: unit,
            message: 'Confirma la unidad de ' + label.toLowerCase() + '.',
          });
      } else if (suffix && fold(suffix) !== fold(unit ?? '')) {
        warnings.push({
          key: key,
          message: 'Verifica ' + label.toLowerCase() + ' y su unidad.',
        });
        continue;
      }
      values[key] = match[1].replace(',', '.');
    } else if (!options || options.includes(text)) values[key] = text;
  }
  return { values, warnings };
}

export interface Entry {
  id: number;
  code: string;
  level: string;
  zone: string;
  serial: string;
  identifier?: string;
}
export function nextEntry(
  db: Inventory,
  type: string,
  rows: Entry[],
  unit?: string,
): Entry {
  if (type === 'VRF') {
    const kind = unit && vrfKinds[unit];
    type = !kind
      ? ''
      : kind === 'condensador' || kind === 'evaporador_interior'
        ? unitSeries(kind === 'condensador')
        : type;
  }
  const siteCode = db.property.code?.trim().toUpperCase();
  const prefix = siteCode && type ? siteCode + '-' + type + '-' : '';
  let last = 0;
  const reserved = db.all.flatMap(asset => [
    asset.codigo,
    ...(asset.equipment_qr_labels ?? []).map(label => label.code),
  ]);
  for (const code of [...reserved, ...rows.map(r => r.code)]) {
    const c = code?.trim().toUpperCase();
    if (c?.startsWith(prefix)) {
      const n = Number(c.slice(prefix.length));
      if (Number.isSafeInteger(n) && n > last) last = n;
    }
  }
  return {
    id: (rows.at(-1)?.id ?? 0) + 1,
    code: prefix ? prefix + String(last + 1).padStart(3, '0') : '',
    level: '',
    zone: '',
    serial: '',
  };
}
export function detail(type: string, v: Values) {
  if (!HVAC_TYPES.has(type)) return writeFields(type, v);
  const result: Record<string, unknown> = {};
  const vent = ['VENT', 'PRE', 'JF', 'INA', 'EXM', 'EXA'].includes(type);
  const driveData: Record<string, unknown> = {};
  const aliases: Values = {
    ano_operacion: type === 'VRF' ? 'anio_operacion' : 'ano_operacion',
    gas: type === 'SP' || type === 'VRF' ? 'refrigerante' : 'tipo_refrigerante',
    cool: type === 'VRF' ? 'capacidad' : 'capacidad_enfriamiento',
    motor: type.startsWith('TOE') ? 'cap_motor' : 'capacidad_motor',
    coldUnit: 'unidad_enfriamiento',
    tankUnit: 'unidad_tanque_salmuera',
  };
  const driveKeys: Values = {
    driveBrand: 'marca',
    driveModel: 'modelo',
    drivePower: 'capacidad',
    driveVoltage: 'voltaje',
    driveYear: 'anio_operacion',
    driveUnit: 'unidad',
  };
  for (const { key, numeric, options, unit } of fields(type, v)) {
    const value = v[key]?.trim();
    if (!value || key === 'drive') continue;
    const target = driveKeys[key] ? driveData : result;
    target[driveKeys[key] ?? aliases[key] ?? key] = numeric
      ? Number(value)
      : value;
    if (options && unit && v[unit])
      target[driveKeys[unit] ?? aliases[unit] ?? unit] = v[unit];
  }
  if (v.drive) {
    if (vent)
      result.subcomponentes =
        v.drive === 'Sí' ? [{ tipo: 'vdf', ...driveData }] : [];
    else result.vdf = { tiene_vdf: v.drive === 'Sí', ...driveData };
  }
  const classification: Values = {
    BACHC: 'Condensada',
    BACHP: 'Primaria',
    BACHS: 'Secundaria',
    TOECH: 'chiller',
    TOEDC: 'datacenter',
    FACO: 'Fan coils',
    UMA: 'UMA',
  };
  if (classification[type]) result.tipo = classification[type];
  if (type === 'CHAG') result.tipo_chiller = 'Agua';
  if (type === 'CHAI') result.tipo_chiller = 'Aire';
  if (type === 'VRF' && v.tipo) result.tipo = vrfKinds[v.tipo];
  return result;
}
export function identifier(type: string): Field | undefined {
  if (type === 'PAT') return f('numero', 'Número de pozo');
  if (['TBELEC', 'TBDIST', 'TBAUT'].includes(type))
    return f('rotulo', 'Rótulo');
  if (
    [
      'CISAP',
      'CISBCI',
      'CPTAG',
      'TTA',
      'GELEC',
      'EXM',
      'INA',
      'BDESG',
      'JF',
      'PRE',
      'TOECH',
      'TOEDC',
      'AUTO',
    ].includes(type)
  )
    return { ...f('numero_unidad', 'N.º de unidad'), numeric: true };
}
export async function createAssets(
  db: Inventory,
  kind: Kind,
  rows: Entry[],
  values: Values,
  parts: Record<string, unknown> = {},
) {
  if (
    !db.property.is_active ||
    !db.kinds.some(k => k.id === kind.id) ||
    !rows.length ||
    rows.length > 100 ||
    rows.some(r => !db.levels.some(o => o.value === r.level))
  )
    throw Error('Revisa el inmueble, el tipo y las ubicaciones.');
  const codes = rows.map(row => row.code.trim().toUpperCase());
  if (
    codes.some(
      code => code.length > 50 || !/^[A-Z0-9]+(-[A-Z0-9]+)+$/.test(code),
    ) ||
    new Set(codes).size !== codes.length
  )
    throw Error('Revisa los códigos. Deben ser válidos y únicos.');
  if (kind.abreviatura === 'VRF' && !vrfKinds[values.tipo])
    throw Error('Selecciona el tipo de unidad.');
  if (!validPump(kind.abreviatura, values))
    throw Error('Selecciona el tipo de bomba.');
  const tech = detail(kind.abreviatura, values);
  const identity = identifier(kind.abreviatura);
  // Un solo INSERT conserva la atomicidad y aplica RLS y la reserva global de códigos.
  const { data, error } = await getSupabaseClient()
    .from('equipos')
    .insert(
      rows.map(row => ({
        id_property: db.property.id,
        id_equipamento: kind.id,
        codigo: row.code.trim().toUpperCase(),
        ubicacion: row.level,
        detalle_ubicacion: row.zone.trim() || null,
        estatus: 'ACTIVO',
        config: false,
        equipment_detail: {
          ...tech,
          ...parts,
          ...(identity && row.identifier?.trim()
            ? {
                [identity.key]: identity.numeric
                  ? Number(row.identifier)
                  : row.identifier.trim(),
              }
            : {}),
          ...(row.serial.trim() ? { serie: row.serial.trim() } : {}),
        },
      })),
    )
    .select(
      'id,codigo,ubicacion,detalle_ubicacion,id_equipamento,estatus,equipment_detail',
    );
  if (error)
    throw Error(
      error.code === '23505'
        ? 'Hay un código registrado. Revisa los códigos del grupo.'
        : 'No se pudo confirmar el registro. Comprueba el inventario antes de volver a intentar.',
    );
  return data as Asset[];
}

// Solo se actualizan los campos modificados. Se conserva el resto de la ficha histórica.
export function applyEdits(
  original: Record<string, unknown>,
  type: string,
  before: Values,
  after: Values,
) {
  if (!HVAC_TYPES.has(type)) return writeFields(type, after, original, before);
  const result = { ...original };
  const initial = detail(type, before);
  const next = detail(type, after);
  const patch = (
    target: Record<string, unknown>,
    a: Record<string, unknown>,
    b: Record<string, unknown>,
  ) => {
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (key === 'vdf' || key === 'subcomponentes' || a[key] === b[key])
        continue;
      if (b[key] === undefined) delete target[key];
      else target[key] = b[key];
    }
  };
  patch(result, initial, next);
  // Las fichas antiguas pueden usar otra clave para el mismo campo.
  // Evita que el valor anterior vuelva a aparecer al editar o vaciar el campo.
  for (const [a, b] of [
    ['ano_operacion', 'anio_operacion'],
    ['tipo_refrigerante', 'refrigerante'],
    ['capacidad_enfriamiento', 'capacidad'],
    ['capacidad_motor', 'cap_motor'],
  ]) {
    const key = a in initial || a in next ? a : b;
    const alias = key === a ? b : a;
    if (initial[key] === next[key] || !(alias in original)) continue;
    if (next[key] === undefined) delete result[alias];
    else result[alias] = next[key];
    if (!(key in original)) delete result[key];
  }
  if (before.serie !== after.serie) {
    if (after.serie?.trim()) result.serie = after.serie.trim();
    else delete result.serie;
  }
  const changed = Object.keys({ ...before, ...after }).some(
    k => k.startsWith('drive') && before[k] !== after[k],
  );
  if (changed) {
    const vent = ['VENT', 'PRE', 'JF', 'INA', 'EXM', 'EXA'].includes(type);
    const parts = Array.isArray(original.subcomponentes)
      ? original.subcomponentes
      : [];
    const index = parts.findIndex(p => p?.tipo === 'vdf');
    const read = (d: Record<string, unknown>) =>
      ((vent && Array.isArray(d.subcomponentes)
        ? d.subcomponentes.find(p => p?.tipo === 'vdf')
        : d.vdf) ?? {}) as Record<string, unknown>;
    const drive = after.drive === 'Sí' ? { ...read(original) } : {};
    patch(drive, read(initial), read(next));
    if (vent) {
      const updated = [...parts];
      if (after.drive === 'Sí') {
        const vdf = { ...drive, tipo: 'vdf' };
        if (index >= 0) updated[index] = vdf;
        else updated.push(vdf);
      } else if (index >= 0) updated.splice(index, 1);
      result.subcomponentes = updated;
    } else if (after.drive)
      result.vdf = { ...drive, tiene_vdf: after.drive === 'Sí' };
    else delete result.vdf;
  }
  return result;
}
