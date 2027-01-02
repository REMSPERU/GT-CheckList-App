import type { Asset, Data } from './types';
export const UNASSIGNED = 'Activos sin asignar';
export const label = (a: Asset) => (a.out ? 'Condensador' : 'Evaporador');
export const count = (list: Asset[], out: boolean) =>
  list.filter(u => u.out === out).length;
export const assetCount = (n: number) => n + (n === 1 ? ' activo' : ' activos');
export const totals = (list: Asset[]) =>
  [true, false]
    .map(o => {
      const n = count(list, o);
      return (
        n + ' ' + (o ? 'condensador' : 'evaporador') + (n === 1 ? '' : 'es')
      );
    })
    .join(' · ');

export function selectionLabel(units: Asset[]) {
  const outside = count(units, true);
  if (outside && outside < units.length)
    return assetCount(units.length) + ' seleccionados';
  const noun = outside ? 'condensador' : 'evaporador';
  return units.length === 1
    ? '1 ' + noun + ' seleccionado'
    : units.length + ' ' + noun + 'es seleccionados';
}

export function connectionWarning(units: Asset[]) {
  if (!units.length) return 'Sin activos';
  if (!count(units, true)) return 'Falta el condensador';
  if (count(units, true) > 1) return 'Deja un solo condensador';
  if (!count(units, false)) return 'Faltan evaporadores';

  return '';
}
export function difference(before: Data, after: Data) {
  const prior = new Map(before.units.map(a => [a.id, a.sys]));
  return {
    version: before.version,
    systems: [
      ...before.systems
        .filter(x => !after.systems.some(y => y.id === x.id))
        .map(x => ({ ...x, removed: true })),
      ...after.systems.filter(
        x => !before.systems.some(y => y.id === x.id && y.name === x.name),
      ),
    ],
    units: after.units
      .filter(a => a.changes || prior.get(a.id) !== a.sys)
      .map(a =>
        a.id.startsWith('local')
          ? a
          : { id: a.id, sys: a.sys, changes: a.changes },
      ),
  };
}

/** Una selección parcial se desmarca. Las otras unidades no cambian. */
export function toggleUnits(chosen: string[], group: Asset[]) {
  const ids = new Set(group.map(unit => unit.id));
  return chosen.some(id => ids.has(id))
    ? chosen.filter(id => !ids.has(id))
    : [...chosen, ...ids];
}
