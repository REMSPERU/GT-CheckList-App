import type { Asset } from './types';

export type ReportAsset = Pick<
  Asset,
  | 'id'
  | 'siteId'
  | 'site'
  | 'code'
  | 'type'
  | 'floor'
  | 'detail'
  | 'brand'
  | 'model'
  | 'cat'
  | 'state'
  | 'events'
>;

export const inventoryFields = [
  'Código',
  'Inmueble',
  'Tipo',
  'Ubicación',
  'Estado',
  'Categoría',
  'Marca',
  'Modelo',
];
export const retirementFields = [
  'Código',
  'Inmueble',
  'Movimiento',
  'Fecha efectiva',
  'Motivo',
  'Responsable',
  'Reemplazo',
  'Tipo',
  'Ubicación',
  'Observaciones',
];

export function assetRow(
  a: ReportAsset & { loc: string },
  title: 'Vigentes' | 'Bajas' | 'Historial',
) {
  const e = a.events?.[0];
  const cells =
    title === 'Bajas'
      ? [
          a.code,
          a.site,
          e?.action || (a.state === 'Bajas' ? 'Baja' : 'Sin registrar'),
          e?.date || 'Sin fecha',
          e?.reason,
          e?.actor,
          e?.replacement?.code,
          a.type,
          a.loc,
          e?.note,
        ]
      : [
          a.code,
          a.site,
          a.type,
          a.loc,
          a.state === 'Programadas' ? 'Baja programada' : 'Vigente',
          a.cat,
          a.brand,
          a.model,
        ];
  return cells.map(v => v ?? '');
}

export function auditorFields(title: string) {
  return title === 'Vigentes'
    ? inventoryFields
    : title === 'Bajas'
      ? [
          'Código',
          'Inmueble',
          'Movimiento',
          'Fecha efectiva',
          'Motivo',
          'Tipo',
          'Ubicación',
        ]
      : [];
}

export function csv(rows: string[][]) {
  return new Blob(
    [
      '\uFEFF',
      rows
        .map(r =>
          r
            .map(
              v =>
                '"' +
                v
                  .replace(/^([\s]*[=+@-]|[\t\r])/, "'$1")
                  .replaceAll('"', '""') +
                '"',
            )
            .join(';'),
        )
        .join('\r\n'),
    ],
    { type: 'text/csv;charset=utf-8' },
  );
}
