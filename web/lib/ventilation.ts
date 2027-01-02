import type { AdminEquipmentTypeRow } from '@/types/admin';

// Una familia de inventario. Las fichas y los checklists conservan su tipo original.
const kinds = new Map([
  ['VENT', ''],
  ['JF', 'JET FAN'],
  ['PRE', 'PRESURIZADOR'],
  ['EXM', 'MONOXIDO'],
  ['INA', 'INYECCION'],
  ['EXA', 'AIRE'],
]);

export function isVentilation(type: AdminEquipmentTypeRow) {
  return kinds.has(type.abreviatura?.trim().toUpperCase() ?? '');
}

export function ventilationCatalog(types: AdminEquipmentTypeRow[]) {
  const members = types.filter(isVentilation);
  const primary = members.find(t => t.abreviatura?.trim().toUpperCase() === 'VENT') ?? members[0];
  const byId = new Map(members.map(t => [t.id, kinds.get(t.abreviatura!.trim().toUpperCase())!]));
  return { primary, byId, ids: members.map(t => t.id) };
}

const aliases: Record<string, string> = {
  'jetfan': 'JET FAN',
  'jet fans': 'JET FAN',
  'extraccion de aire': 'AIRE',
  'inyeccion de aire': 'INYECCION',
  'extraccion de monoxido': 'MONOXIDO',
  'presurizador de escaleras': 'PRESURIZADOR',
};
export function ventilationKind(value: string) {
  const raw = value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/\s+/g, ' ');
  return Object.hasOwn(aliases, raw) ? aliases[raw] : raw.toUpperCase();
}

export function matchesVentilation(query: string) {
  const q = query
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return (
    [
      'ventilacion mecanica',
      'jet fans',
      'jetfans',
      'presurizadores',
      'extractores',
      'inyectores',
      'presurizador de escaleras',
      'presurizacion',
      'extraccion de monoxido',
      'inyeccion de aire',
      'extraccion de aire',
    ].some(label => label.includes(q)) || kinds.has(q.toUpperCase())
  );
}
