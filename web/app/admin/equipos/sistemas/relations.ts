import { systemReference } from './identity';
import type { Data } from '@/modules/vrv/domain/types';

export async function exportRelations(data: Data) {
  const { Workbook } = await import('exceljs');
  const book = new Workbook();
  const sheet = book.addWorksheet('Relaciones', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  sheet.columns = [
    { header: 'Código del activo', width: 26 },
    { header: 'Sistema', width: 40 },
    { header: 'Unidad', width: 22 },
    { header: 'Ubicación', width: 36 },
    { header: 'Marca', width: 22 },
    { header: 'Modelo', width: 28 },
  ];
  for (const a of data.units)
    sheet.addRow([
      a.code,
      systemReference(data.prefix, a.sys),
      a.out ? 'Condensador' : 'Evaporador',
      a.place,
      a.brand,
      a.model,
    ]);
  sheet.autoFilter = 'A1:F1';
  sheet.eachRow((row, i) => {
    row.height = i === 1 ? 28 : 21;
    row.eachCell({ includeEmpty: true }, (cell, col) => {
      cell.font = {
        name: 'Calibri',
        size: 11,
        bold: i === 1,
        color: { argb: i === 1 ? 'FFFFFFFF' : 'FF193344' },
      };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: {
          argb:
            i === 1
              ? 'FF00694F'
              : col === 2
                ? 'FFE4F4EE'
                : i % 2
                  ? 'FFF5F8F9'
                  : 'FFFFFFFF',
        },
      };
      cell.alignment = { vertical: 'middle', indent: 1 };
    });
  });
  const url = URL.createObjectURL(
    new Blob([await book.xlsx.writeBuffer()], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
  );
  const a = document.createElement('a');
  a.href = url;
  a.download = data.prefix + '-VRV.xlsx';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export async function readRelations(data: Data, file: File) {
  if (file.size > 3000000) throw Error('Usa un Excel de hasta 3 MB.');
  const { Workbook } = await import('exceljs');
  const book = new Workbook();
  await book.xlsx.load(await file.arrayBuffer());
  const sheet = book.getWorksheet('Relaciones');
  if (
    !sheet ||
    sheet.getCell('A1').text !== 'Código del activo' ||
    sheet.getCell('B1').text !== 'Sistema' ||
    sheet.rowCount > 5001
  )
    throw Error(
      'Usa el Excel de relaciones descargado aquí, con hasta 5000 filas.',
    );
  const seen = new Set<string>(),
    systems = data.systems.slice(),
    units = data.units.map(a => ({ ...a })),
    changes: string[] = [];
  const reference = (id: string) => systemReference(data.prefix, id);
  // Aceptar también los nombres de los archivos anteriores a la codificación.
  const destinations = new Map<string, string>();
  for (const system of systems)
    destinations.set(system.name.toUpperCase(), system.id);
  for (const system of systems)
    destinations.set(reference(system.id).toUpperCase(), system.id);
  const byCode = new Map<string, (typeof units)[number] | null>();
  for (const unit of units) {
    const key = unit.code?.trim().toUpperCase();
    if (key) byCode.set(key, byCode.has(key) ? null : unit);
  }
  let next = data.next;
  sheet.eachRow((row, i) => {
    if (i === 1) return;
    const code = row.getCell(1).text.trim().toUpperCase(),
      name = row.getCell(2).text.trim();
    const formula = row.getCell(1).formula || row.getCell(2).formula;
    if (!code && !name && !formula) return;
    const a = byCode.get(code);
    if (!code || !a || seen.has(code) || name.length > 52 || formula)
      throw Error(
        'Fila ' +
          i +
          ' · Revisa el código, el nombre del sistema o si hay duplicados.',
      );
    seen.add(code);
    const key = name.toUpperCase();
    let target = destinations.get(key) || '';
    if (!target && name) {
      const id = String(next++);
      const newCode = reference(id);
      if (/(^|-)AA-VRV-/i.test(name) && key !== newCode.toUpperCase())
        throw Error(
          'Fila ' + i + ' · Revisa el código de sistema ' + name + '.',
        );
      target = id;
      systems.push({ id, name: newCode });
      destinations.set(key, id);
      destinations.set(newCode.toUpperCase(), id);
    }
    if (a.sys === target) return;
    changes.push(
      code +
        ' · ' +
        (reference(a.sys) || 'Sin asignar') +
        ' → ' +
        (reference(target) || 'Sin asignar'),
    );
    a.sys = target;
  });
  const original = new Map(data.units.map(a => [a.id, a.sys]));
  const incoming = new Set(
    units.filter(a => a.out && a.sys !== original.get(a.id)).map(a => a.sys),
  );
  const condensers = new Set<string>();
  for (const unit of units) {
    if (!unit.sys || !unit.out) continue;
    if (condensers.has(unit.sys) && incoming.has(unit.sys))
      throw Error(reference(unit.sys) + ' admite un solo condensador.');
    condensers.add(unit.sys);
  }
  if (!changes.length) throw Error('No hay cambios para aplicar.');
  if (changes.length > 500 || next - data.next > 100)
    throw Error('Importa hasta 500 cambios y 100 sistemas por vez.');
  return { changes, next: { ...data, systems, units, next } };
}
