import type { AdminEquipmentTypeRow } from '@/types/admin';
import type { DBEquipo } from '@/services/admin/property-assets';
import { ventilationCatalog } from '@/lib/ventilation';
import { hvacFamilies, names } from './inventory-labels';

export type Kind = AdminEquipmentTypeRow & {
  count: number;
};
export type Group = {
  id: string;
  nombre: string;
  totalEquipos: number;
  types: Kind[];
};
export type Tile = Kind & { members?: Kind[] };

export function familyTiles(group: Group): Tile[] {
  if (!group.nombre.toLowerCase().includes('hvac')) return group.types;
  const tiles: Tile[] = [];
  for (const { name, codes } of hvacFamilies) {
    const members = group.types.filter(t =>
      codes.includes(t.abreviatura ?? ''),
    );
    if (members.length < 2) continue;
    const representative =
      codes
        .map(code => members.find(t => t.abreviatura === code && t.image_url))
        .find(Boolean) ?? members[0];
    tiles.push({
      ...representative,
      id: 'family-' + codes[0],
      nombre: name,
      members,
      count: members.reduce((sum, t) => sum + t.count, 0),
    });
  }
  const grouped = new Set(tiles.flatMap(t => t.members ?? []));
  return [...tiles, ...group.types.filter(t => !grouped.has(t))];
}

/** Count each active root once, including ventilation types without a specialty. */
export function inventoryGroups(
  equipmentTypes: AdminEquipmentTypeRow[],
  roots: DBEquipo[],
): Group[] {
  const ventilation = ventilationCatalog(equipmentTypes);
  const counts = new Map<string, number>();
  for (const row of roots) {
    if (!row.id_equipamento) continue;
    const id = ventilation.byId.has(row.id_equipamento)
      ? ventilation.primary.id
      : row.id_equipamento;
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }

  // The type catalog already includes the specialty for every type.
  const groups = new Map<string, Group>();
  for (const type of equipmentTypes) {
    const count = counts.get(type.id);
    if (!count) continue;
    const id = type.systemId ?? 'uncategorized';
    const group: Group = groups.get(id) ?? {
      id,
      nombre: type.systemName || 'Sin especialidad',
      types: [],
      totalEquipos: 0,
    };
    group.types.push({
      ...type,
      nombre:
        type.id === ventilation.primary?.id
          ? 'Ventilación mecánica'
          : (names[type.abreviatura ?? ''] ?? type.nombre),
      count,
    });
    group.totalEquipos += count;
    groups.set(id, group);
  }
  return [...groups.values()].sort(
    (a, b) =>
      Number(a.id === 'uncategorized') - Number(b.id === 'uncategorized') ||
      a.nombre.localeCompare(b.nombre, 'es'),
  );
}

/** Resolve a catalog tile or a bookmarked individual type within this property. */
export function inventoryTarget(
  groups: Group[],
  catalog: AdminEquipmentTypeRow[],
  id: string,
) {
  const vent = ventilationCatalog(catalog);
  const key = vent.byId.has(id) ? vent.primary.id : id;
  for (const group of groups) {
    const tiles = familyTiles(group);
    const tile: Tile | undefined =
      tiles.find(t => t.id === key) ?? group.types.find(t => t.id === key);
    if (!tile) continue;
    const ventilation = vent.byId.has(tile.id);
    const members = ventilation
      ? catalog.filter(t => vent.byId.has(t.id)).map(t => ({ ...t, count: 0 }))
      : (tile.members ?? [tile]);
    return {
      group,
      tile,
      ventilation,
      vent,
      members,
      ids: members.map(t => t.id),
    };
  }
}
