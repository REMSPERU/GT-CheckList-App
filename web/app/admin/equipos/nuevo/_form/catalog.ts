import type { Field, Values } from './inventory';
import {
  PUMP_TYPES,
  setPumpType,
  usesPumpTypes,
  isPumpType,
} from '@/lib/equipment-pump-types';

export const HVAC_TYPES = new Set(
  'AGU AUTO BACHC BACHP BACHS BADC BADP CHAG CHAI FACO JF PRE SP TOECH TOEDC UMA VENT VRF INA EXM EXA'.split(
    ' ',
  ),
);
export const text = (key: string, label: string, example?: string): Field => ({
  key,
  label,
  example,
});
export const number = (key: string, label: string, unit?: string): Field => ({
  key,
  label,
  unit,
  numeric: true,
});
export const choice = (
  key: string,
  label: string,
  items: Record<string, string> | string[],
): Field =>
  Array.isArray(items)
    ? { key, label, options: items }
    : { key, label, options: Object.keys(items), names: items };
const yn = (k: string, l: string) => choice(k, l, { SI: 'Sí', NO: 'No' });
const yes = (v: string) => ['SI', 'Sí', 'true'].includes(v);
const brand = text('marca', 'Marca'),
  model = text('modelo', 'Modelo');
const year = number('anio_operacion', 'Año de operación'),
  oldYear = number('ano_operacion', 'Año de operación');
const plate = [brand, model, year],
  legacy = [brand, model, oldYear];
const software = [
  text('software_nombre', 'Software'),
  text('software_marca', 'Marca del software'),
  text('software_version', 'Versión'),
  yn('tiene_servidor', 'Servidor'),
];
const flow = text('capacidad_bomba', 'Caudal', 'Ej. 45 GPM'),
  power = text('capacidad_motor', 'Potencia del motor', 'Ej. 5 HP');
const tank = text('capacidad', 'Capacidad', 'Ej. 80 m³');
const notes = text('observaciones', 'Observaciones');
const source = text('bomba_capacidad', 'Caudal de la bomba', 'Ej. 120 GPM');
const motor = text('motor_potencia', 'Potencia del motor', 'Ej. 20 HP');
const fireTypes = {
  panel_central: 'Panel central',
  sensor_humo_temp: 'Sensor de humo o temperatura',
  estacion_manual: 'Estación manual',
  fuente_nac: 'Fuente NAC',
  alerta_modulo: 'Alerta o módulo',
  audio_comunicacion: 'Audio y comunicación',
};
const subtypes: Record<string, string[]> = {
  panel_central: ['CONVENCIONAL', 'DIRECCIONABLE'],
  sensor_humo_temp: ['Humo', 'Temperatura'],
  alerta_modulo: ['Luz Estroboscopica', 'Minimodulo', 'Modulo'],
  audio_comunicacion: [
    'Amplificador',
    'Jack de Telefono',
    'Telefono de Bombero',
  ],
  almacenamiento: ['DVR', 'NVR'],
  switch: ['COMPARTIDO', 'USO EXCLUSIVO'],
  tecnologia_acceso: ['CONVENCIONAL', 'LECTOR_PLACAS', 'LECTOR_UHF'],
  dispositivo_tecnologia: ['CONVENCIONAL', 'LECTOR_PLACAS', 'LECTOR_UHF'],
};
const captions: Record<string, string> = {
  CONVENCIONAL: 'Convencional',
  DIRECCIONABLE: 'Direccionable',
  'Luz Estroboscopica': 'Luz estroboscópica',
  Minimodulo: 'Minimódulo',
  Modulo: 'Módulo',
  'Jack de Telefono': 'Jack de teléfono',
  'Telefono de Bombero': 'Teléfono de bombero',
  COMPARTIDO: 'Compartido',
  'USO EXCLUSIVO': 'Uso exclusivo',
  LECTOR_PLACAS: 'Lector de placas',
  LECTOR_UHF: 'Lector UHF',
};
const subtype = (v: Values) =>
  subtypes[v.tipo]
    ? [
        choice(
          'sub_tipo',
          'Subtipo',
          Object.fromEntries(subtypes[v.tipo].map(k => [k, captions[k] ?? k])),
        ),
      ]
    : [];
const mounting = [
  text('rotulo', 'Rótulo'),
  text('tipo_tablero', 'Tipo de tablero'),
  text('detalle_tecnico.tipo_tablero', 'Montaje', 'Ej. Adosado'),
  text('detalle_tecnico.fases', 'Fases', 'Ej. Trifásico 3 hilos'),
  number('detalle_tecnico.voltaje', 'Voltaje', 'V'),
];
const conditions = Object.entries({
  barra_tierra: 'Barra de tierra',
  mandil_proteccion: 'Mandil de protección',
  terminal_electrico: 'Terminal eléctrico',
  puerta_mandil_aterrados: 'Puerta y mandil aterrados',
  mangas_termo_contraibles: 'Mangas termocontraíbles',
  diagrama_unifilar_directorio: 'Diagrama unifilar y directorio',
}).map(([k, l]) =>
  choice('condiciones_especiales.' + k, l, { true: 'Sí', false: 'No' }),
);
const cistern = [tank, yn('comparte_cisterna', 'Cisterna compartida')];
const guard = [
  choice('tipo', 'Tipo de dispositivo', {
    camara: 'Cámara',
    grabador: 'Grabador',
    almacenamiento: 'Almacenamiento',
    pantalla: 'Pantalla',
    switch: 'Switch',
    servidor: 'Servidor',
  }),
];
const common: Record<string, Field[]> = {
  ASC: [
    ...legacy,
    text('capacidad', 'Capacidad', 'Ej. 1 150 kg'),
    choice('tipo_llamada', 'Tipo de llamada', {
      BOTONERA: 'Botonera',
      TARJETA: 'Tarjeta',
      OTRO: 'Otro',
    }),
    yn('llamada_anticipada', 'Llamada anticipada'),
  ],
  PLATDISC: [
    brand,
    model,
    text('capacidad', 'Capacidad', 'Ej. 200 kg'),
    text('tiempo_operacion', 'Tiempo de operación', 'Ej. 30 s'),
  ],
  'CMA-ASC': [text('denominacion', 'Denominación'), notes],
  MAMP: [
    brand,
    text('modelo_freno', 'Modelo del freno'),
    text('tipo_vidrio', 'Tipo de vidrio'),
  ],
  CENTTEL: [
    choice('tipo', 'Tipo', {
      ANALOGICA: 'Analógica',
      DIGITAL: 'Digital',
      switch_central: 'Switch central',
      telefono: 'Teléfono',
    }),
    ...plate,
  ],
  TRAIS: [...plate, text('capacidad', 'Potencia aparente', 'Ej. 100 kVA')],
  BBAR: [...legacy, text('capacidad', 'Corriente nominal', 'Ej. 800 A')],
  GELEC: [
    ...legacy,
    text('capacidad', 'Potencia', 'Ej. 260 kW'),
    text('voltaje', 'Voltaje', 'Ej. 220 V'),
  ],
  LUZ: [
    brand,
    model,
    number('capacidad_bateria', 'Capacidad de batería', 'Ah'),
    number('ano_instalacion', 'Año de instalación'),
  ],
  PAT: [
    text('grupo', 'Grupo'),
    text('numero', 'Número de pozo'),
    text('denominacion', 'Denominación'),
  ],
  SUBEST: [
    ...plate,
    text('potencia_contratada', 'Potencia contratada', 'Ej. 500 kW'),
  ],
  TTA: [
    text('tipo_transferencia', 'Tipo de transferencia'),
    text('marca_modulo', 'Marca del módulo'),
    text('modelo_modulo', 'Modelo del módulo'),
    oldYear,
    notes,
  ],
  TBELEC: [...mounting, ...conditions],
  TBDIST: mounting,
  TBAUT: mounting,
  BDOP: [...plate, power],
  BDTQ: [...plate, power],
  REGUL: plate,
  VRPS: plate,
  TFILT: [...plate, yn('filtro_racor', 'Filtro Racor')],
  THIDRO: [brand, model, number('capacidad_l', 'Capacidad', 'L'), year],
  BJOCK: [...legacy, motor, source],
  SEGPEAT: [text('sistema_operacion', 'Sistema de operación'), ...software],
  SRVDC: plate,
};
export function catalogFields(type: string, v: Values): Field[] {
  if (usesPumpTypes(type))
    return [
      { ...choice('tipo', 'Tipo de bomba', [...PUMP_TYPES]), required: true },
      ...plate,
      flow,
      power,
      text('tipo_bomba', 'Tecnología de la bomba'),
      text('detalle_tipo_bomba', 'Detalle de la bomba'),
      notes,
    ];
  switch (type) {
    case 'RHUM':
      return [
        choice('tipo', 'Tipo de instalación', [
          'Gabinete',
          'Rociadores',
          'Estación',
          'Siamesa',
          'Válvula Reguladora',
        ]),
        ...(v.tipo === 'Gabinete' || v.tipo === 'Estación'
          ? [
              yn('manguera', 'Manguera'),
              yn('valvula_angular', 'Válvula angular'),
            ]
          : []),
        number('presion', 'Presión', 'PSI'),
        number('caudal', 'Caudal', 'GPM'),
        notes,
      ];
    case 'SINC':
      return [
        choice('tipo', 'Tipo de dispositivo', fireTypes),
        ...subtype(v),
        ...plate,
        ...(v.tipo === 'panel_central' || !v.tipo
          ? [
              text('tipo_sistema', 'Tipo de sistema'),
              text('estado_sistema', 'Estado del sistema'),
            ]
          : []),
        ...(v.tipo === 'alerta_modulo'
          ? [yn('con_parlantes', 'Con parlantes')]
          : []),
      ];
    case 'CCTV':
      return [
        ...guard,
        ...subtype(v),
        ...plate,
        ...(v.tipo === 'pantalla'
          ? [number('tam_pulgadas', 'Tamaño', 'pulg')]
          : []),
        ...(v.tipo === 'almacenamiento'
          ? [text('capacidad', 'Capacidad', 'Ej. 4 TB')]
          : []),
        ...(!v.tipo || ['grabador', 'servidor'].includes(v.tipo)
          ? [text('sistema_operacion', 'Sistema de operación'), ...software]
          : []),
      ];
    case 'SEGVEH':
      return [
        choice('tipo', 'Tipo de dispositivo', {
          controlador_vehicular: 'Controlador vehicular',
          dispositivo_tecnologia: 'Dispositivo de acceso',
          tecnologia_acceso: 'Tecnología de acceso',
          servidor_vehicular: 'Servidor vehicular',
          tranquera: 'Tranquera',
        }),
        ...subtype(v),
        ...(['controlador_vehicular', 'tecnologia_acceso'].includes(v.tipo)
          ? []
          : plate),
        ...(!v.tipo || v.tipo === 'controlador_vehicular'
          ? [software[0], software[2]]
          : []),
      ];
    case 'BINC':
      return [
        choice('tipo', 'Tipo de bomba', {
          DIESEL: 'Diésel',
          ELECTRICA: 'Eléctrica',
        }),
        source,
        number('bomba_ano', 'Año de la bomba'),
        text('motor_marca', 'Marca del motor'),
        text('motor_modelo', 'Modelo del motor'),
        motor,
        number('motor_ano', 'Año del motor'),
        text('tablero_marca', 'Marca del tablero'),
        text('tablero_modelo', 'Modelo del tablero'),
        yn('vacuometro', 'Vacuómetro'),
        text('tanque_combustible', 'Tanque de combustible'),
      ];
    case 'PCORT':
      return [
        text('marca_puerta', 'Marca de la puerta'),
        text('modelo_puerta', 'Modelo de la puerta'),
        choice('tipo_cierre', 'Tipo de cierre', [
          'Bisagra Hidráulica',
          'Brazo Hidráulico',
          'Ninguno',
          'Otro',
        ]),
        text('marca_cierre', 'Marca del cierre'),
        text('modelo_cierre', 'Modelo del cierre'),
        yn('tiene_barra_antipanico', 'Barra antipánico'),
        ...(yes(v.tiene_barra_antipanico)
          ? [
              text('marca_barra', 'Marca de la barra'),
              text('modelo_barra', 'Modelo de la barra'),
            ]
          : []),
      ];
    case 'CISAP':
    case 'CPTAG':
      return [...cistern, text('observacion', 'Observación')];
    case 'TANQUELE':
      return [
        ...cistern,
        ...(yes(v.comparte_cisterna)
          ? [text('detalle_compartir', 'Con qué sistema comparte')]
          : []),
      ];
    case 'CISBCI':
      return [
        tank,
        yn('compartida', 'Cisterna compartida'),
        yn('plato_antivortice', 'Plato antivórtice'),
        ...(yes(v.compartida)
          ? [text('sistem_comparte', 'Sistema compartido')]
          : []),
      ];
    default:
      return common[type] ?? [...plate, notes];
  }
}

export function display(f: Field, value: string) {
  return f.names?.[value] ?? value;
}
export function yearField(key: string) {
  return /(^|_)(ano|anio)(_|$)/.test(key) || key === 'driveYear';
}
const aliases: Record<string, string[]> = {
  denominacion: ['DENOMINACION'],
  ano_operacion: ['anio_operacion'],
  anio_operacion: ['ano_operacion'],
  tiene_barra_antipanico: ['barra_antipanico'],
  marca_puerta: ['puerta_marca'],
  modelo_puerta: ['puerta_modelo'],
  tipo_cierre: ['cierre_tipo'],
  marca_cierre: ['cierre_marca'],
  modelo_cierre: ['cierre_modelo'],
  marca_barra: ['barra_marca'],
  modelo_barra: ['barra_modelo'],
  'detalle_tecnico.voltaje': ['voltaje'],
  'detalle_tecnico.fases': ['fases'],
};
type Detail = Record<string, unknown>;
function actual(d: Detail, key: string) {
  const [parent, child] = key.split('.');
  if (child ? (d[parent] as Detail)?.[child] != null : d[key] != null)
    return key;
  return aliases[key]?.find(k => d[k] != null) ?? key;
}
export function readFields(d: Detail, type: string, edit: boolean) {
  const values: Values = {};
  const warnings: { key: string; message: string }[] = [];
  for (let pass = 0; pass < 2; pass++) {
    for (const f of catalogFields(type, values)) {
      const { key } = f;
      if (
        values[key] ||
        (!edit &&
          (yearField(key) ||
            [
              'numero',
              'rotulo',
              'observacion',
              'observaciones',
              'estado_sistema',
              'detalle_tipo_bomba',
            ].includes(key)))
      )
        continue;
      const [parent, child] = actual(d, key).split('.');
      const raw = child ? (d[parent] as Detail)?.[child] : d[parent];
      let t = String(raw ?? '').trim();
      if (
        !t ||
        (!edit &&
          /^(pendiente|no legible|sin dato|por confirmar|otros$)/i.test(t))
      )
        continue;
      if (f.options?.includes('SI'))
        t = /^(si|sí|true)$/i.test(t)
          ? 'SI'
          : /^(no|false)$/i.test(t)
            ? 'NO'
            : t;

      if (f.options && !f.options.includes(t)) {
        if (edit && !usesPumpTypes(type)) values[key] = t;
        else if (edit && usesPumpTypes(type))
          warnings.push({ key, message: 'Tipo anterior · ' + t });
        continue;
      }
      if (key === 'tam_pulgadas') t = t.replace(/\s*(?:"|pulg(?:adas)?)$/i, '');
      if (
        f.numeric &&
        (!/^\d+(\.\d+)?$/.test(t) ||
          (yearField(key) && (+t < 1900 || +t > new Date().getFullYear())))
      ) {
        if (pass === 1)
          warnings.push({
            key,
            message:
              'Revisa ' + f.label.toLowerCase() + ' en la ficha original.',
          });
        continue;
      }
      values[key] = t;
    }
  }
  if (edit && d.serie != null) values.serie = String(d.serie);
  return { values, warnings };
}
export function writeFields(
  type: string,
  v: Values,
  original: Detail = {},
  before?: Values,
) {
  const output: Detail =
    usesPumpTypes(type) && isPumpType(v.tipo) && before?.tipo !== v.tipo
      ? setPumpType(original, v.tipo)
      : { ...original };
  const current = catalogFields(type, v);
  const keys = new Set(current.map(f => f.key));
  const previous = before
    ? catalogFields(type, before).filter(f => !keys.has(f.key))
    : [];
  for (const field of [...current, ...previous, text('serie', 'Serie')]) {
    const key = field.key;
    const value = keys.has(key) || key === 'serie' ? v[key]?.trim() : '';
    if (before && value === before[key]) continue;
    if (!value && !before?.[key]) continue;
    const [parent, child] = actual(original, key).split('.');
    const dest = child ? { ...(output[parent] as Detail) } : output;
    const name = child || parent;
    if (!value) delete dest[name];
    else if (key === 'tam_pulgadas') dest[name] = value + '"';
    else if (field.numeric) dest[name] = Number(value);
    else if (field.options?.includes('true')) dest[name] = value === 'true';
    else if (field.options?.includes('SI') && typeof dest[name] === 'boolean')
      dest[name] = value === 'SI';
    else if (
      field.options?.includes('SI') &&
      ['llamada_anticipada', 'tiene_servidor', 'con_parlantes'].includes(key)
    )
      dest[name] = value === 'SI' ? 'Sí' : 'No';
    else dest[name] = value;
    if (child) output[parent] = dest;
  }
  return output;
}
export function validPump(type: string, values: Values) {
  return !usesPumpTypes(type) || isPumpType(values.tipo);
}
