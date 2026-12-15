import type { Worksheet } from 'exceljs';
import {
  circuits,
  shared,
  states,
  type Scenario,
  type Stage,
  type Unit,
  type State,
} from './hvac-simulation';

const names = [
  'Chillers',
  'Bombas HVAC',
  'Torres',
  'Presurización',
  'Extracción de CO',
  'UMA',
  'Inyección',
  'Extracción general',
  'Fan Coils',
  'Splits y autocontenido',
  'Jet Fans',
  'Ablandadores',
];
const stageFamilies = new Map<string, string>([
  ...names
    .slice(3)
    .filter(name => name !== 'UMA' && name !== 'Extracción general')
    .map((name): [string, string] => [name, name]),
  [shared, 'Bombas HVAC'],
]);
for (const circuit of circuits) {
  for (const step of ['condensación', 'primario', 'torre']) {
    stageFamilies.set(
      circuit + ' · ' + step,
      step === 'torre' ? 'Torres' : 'Bombas HVAC',
    );
  }
  if (circuit !== 'Data') stageFamilies.set(circuit + ' · chiller', 'Chillers');
}

function field(sheet: Worksheet, cell: string) {
  const value = sheet.getCell(cell).value;
  if (typeof value === 'string' || typeof value === 'number')
    return String(value).trim();
  if (value === null) return '';
  throw new Error('Se esperaba un dato en ' + sheet.name + ' · ' + cell + '.');
}
function numberAt(sheet: Worksheet, cell: string, editable = false) {
  const v = sheet.getCell(cell).value;
  // Editable blanks must keep the result pending until the user enters a value.
  if (editable && (v === null || v === '')) return Number.NaN;
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0)
    throw new Error('Revisa el valor de ' + sheet.name + ' · ' + cell + '.');
  return v;
}
const normalize = (value: string) =>
  value.trim().replace(/\s+/g, ' ').toUpperCase();

// Read only inputs, never trust the saved formula cache or execute workbook formulas.
export async function readHvac(
  file: File,
  propertyName: string,
): Promise<Scenario> {
  if (file.size > 1024 * 1024 || !file.name.toLowerCase().endsWith('.xlsx'))
    throw new Error('Selecciona un archivo .xlsx de hasta 1 MB.');
  const excel = await import('exceljs');
  const { Workbook } = excel.default || excel;
  const book = new Workbook();
  try {
    await book.xlsx.load(await file.arrayBuffer());
  } catch {
    throw new Error('No se pudo leer el Excel. Revisa el formato del archivo.');
  }
  const base = book.getWorksheet('Pesos base');
  const equipment = book.worksheets.find(sheet =>
    sheet.name.startsWith('Simulación '),
  );
  if (
    !base ||
    !equipment ||
    field(equipment, 'A29') !== 'Código GEMA' ||
    field(base, 'A4') !== 'Familia'
  )
    throw new Error('Usa la plantilla de simulación HVAC con sus dos hojas.');
  if (
    normalize(field(equipment, 'A1').split('|')[0]) !== normalize(propertyName)
  )
    throw new Error('El inmueble del Excel no coincide con el seleccionado.');
  const weights = names.map((_, i) => ({
    name: field(base, 'A' + (5 + i)),
    percent: Number((numberAt(base, 'B' + (5 + i), true) * 100).toFixed(8)),
  }));
  if (!names.every(name => weights.some(w => w.name === name)))
    throw new Error('Revisa los nombres de las familias en Pesos base.');
  const stages: Stage[] = [];
  for (let i = 23; i <= 41; i++) {
    const name = field(base, 'A' + i);
    const unit = field(base, 'B' + i);
    if (
      !stageFamilies.has(name) ||
      stages.some(s => s.name === name) ||
      unit !== (name.endsWith(' · chiller') ? 'TR' : 'equipos')
    )
      throw new Error(
        'Revisa la etapa y unidad de la fila ' + i + ' en Pesos base.',
      );
    stages.push({
      name,
      unit: unit === 'TR' ? 'TR' : 'equipos',
      demand: name.includes(' · ') ? numberAt(base, 'C' + i, true) : null,
    });
  }
  const units: Unit[] = [];
  const codes = new Set<string>();
  if (equipment.rowCount > 5000)
    throw new Error('La hoja de equipos excede las 5000 filas.');
  for (let i = 30; i <= equipment.rowCount; i++) {
    if (!equipment.getRow(i).hasValues) continue;
    const code = normalize(field(equipment, 'A' + i));
    const family = field(equipment, 'B' + i);
    const stage = field(equipment, 'C' + i);
    const factor = numberAt(equipment, 'G' + i);
    const state = field(equipment, 'F' + i) || 'Pendiente';
    if (!code || codes.has(code))
      throw new Error('Código vacío o repetido en la fila ' + i + '.');
    codes.add(code);
    if (factor > 0) {
      if (
        stageFamilies.get(stage) !== family ||
        normalize(field(equipment, 'E' + i)) !== 'ACTIVO' ||
        (family !== 'Chillers' && factor !== 1)
      )
        throw new Error(
          'Revisa familia, etapa, registro y factor de ' + code + '.',
        );
      if (!states.includes(state as State))
        throw new Error('Estado inválido en ' + code + '.');
    }
    units.push({
      code,
      family,
      stage,
      factor,
      state: factor ? (state as State) : 'Pendiente',
      note: factor ? '' : field(equipment, 'I' + i),
    });
  }
  if (!units.some(u => u.factor > 0))
    throw new Error('No hay equipos incluidos en el Excel.');
  return { weights, stages, units };
}
