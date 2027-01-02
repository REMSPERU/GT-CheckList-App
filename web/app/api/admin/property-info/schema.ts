import { z } from 'zod';
const text = z.string().trim().max(250).nullable();
const required = z.string().trim().min(1).max(160);
const area = z.number().min(0).max(1e10).nullable();
const date = z
  .string()
  .refine(
    v => z.iso.date().safeParse(v.split('/').reverse().join('-')).success,
    'Fecha inválida',
  )
  .nullable();
export const groups = ['Administración', 'Supervisión', 'Equipo GEMA'] as const;
const fieldList = (...reserved: string[]) =>
  z
    .array(
      z.object({
        label: required,
        value: z.string().trim().min(1).max(2000),
      }),
    )
    .max(100)
    .refine(fields => {
      const keys = [...reserved, ...fields.map(f => f.label)].map(s =>
        s
          .normalize('NFD')
          .replace(/\p{M}/gu, '')
          .toLowerCase()
          .replace(/\s+/g, ' '),
      );
      return new Set(keys).size === keys.length;
    }, 'Hay campos con el mismo nombre.');
export const contact = z.object({
  fields: fieldList(
    'Nombre',
    'Cargo',
    'Celular',
    'Correo',
    'Teléfono fijo',
    'Grupo',
  ).optional(),
  contactId: z.uuid().optional(),
  version: z.number().int().positive().optional(),
  assignment: z.uuid().optional(),
  name: required,
  role: required,
  group: z.enum(groups),
  phone: z
    .string()
    .regex(/^9\d{8}$/, 'El celular debe tener 9 dígitos y empezar por 9.')
    .nullish(),
  email: z.email('Revisa el correo.').nullish(),
  direct: z
    .string()
    .regex(
      /^(?:\d{7}(?: \d{7})*)?$/,
      'Separa los teléfonos fijos de 7 dígitos con espacios.',
    )
    .max(400)
    .nullish(),
  shared: z.array(z.object({ id: z.uuid(), name: required })).optional(),
});
export const custom = z.object({
  title: required,
  fields: fieldList().refine(
    f => f.length > 0,
    'Añade al menos un campo a la sección.',
  ),
});
export const propertyInfoSchema = z
  .object({
    additional: z
      .object({
        building: fieldList(
          'Categoría',
          'Clase',
          'Certificación',
          'Propiedad',
          'Pisos',
          'Sótanos',
        ).optional(),
        operation: fieldList(
          'Empresa',
          'Servicio',
          'Servicios',
          'Inicio de operaciones',
          'Cese de operaciones',
          'Código GEMA',
          'Código SAP',
          'Zona y cuadrante',
          'Zona',
          'Cuadrante',
        ).optional(),
        location: fieldList(
          'Dirección',
          'Distrito',
          'Ciudad',
          'Latitud',
          'Longitud',
        ).optional(),
        areas: fieldList(
          'Construida',
          'Ocupada',
          'Común',
          'Área construida',
          'Área ocupada',
          'Área común',
        ).optional(),
        note: fieldList('Observación').optional(),
      })
      .default({}),
    people: z.array(contact).max(300),
    note: z.string().trim().max(1000),
    sap: z.number().int().nonnegative().nullable(),
    category: text,
    company: text,
    start: date,
    end: z.union([date, z.literal('Por validar')]),
    services: z.array(required),
    district: text,
    address: text,
    zone: text,
    quadrant: z.number().int().nonnegative().nullable(),
    leed: text,
    owner: text,
    classification: text,
    areas: z.tuple([area, area, area]),
    coords: z
      .tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)])
      .nullable()
      .refine(p => !p || p[0] !== 0 || p[1] !== 0, 'Indica un punto válido.'),
    paths: z.array(z.string()).max(4).default([]),
    sections: z.array(custom).max(80).default([]),
  })
  .refine(
    s =>
      !s.start ||
      !s.end ||
      s.end === 'Por validar' ||
      s.start.split('/').reverse().join('') <=
        s.end.split('/').reverse().join(''),
    'El cese debe ser posterior o igual al inicio.',
  )
  .refine(s => {
    const titles = [
      'Características',
      'Operación',
      'Ubicación',
      'Superficies',
      'Directorio',
      ...s.sections.map(x => x.title),
    ].map(x => x.toLowerCase());
    return new Set(titles).size === titles.length;
  }, 'Ya existe una sección con ese nombre.');
export type PropertyInfo = z.infer<typeof propertyInfoSchema>;
export type RecordInfo = { sheet: PropertyInfo; revision: number };
export const blank: PropertyInfo = {
  additional: {},
  people: [],
  note: '',
  sap: null,
  category: null,
  company: null,
  start: null,
  end: null,
  services: [],
  district: null,
  address: null,
  zone: null,
  quadrant: null,
  leed: null,
  owner: null,
  classification: null,
  areas: [null, null, null],
  coords: null,

  paths: [],
  sections: [],
};
