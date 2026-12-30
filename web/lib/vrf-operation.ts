import type { OperationSummary } from './operation-breakdown';
import type { HvacUnit } from './hvac-services';
import { systemReference } from '@/app/admin/equipos/sistemas/identity';

type Row = OperationSummary['groups'][number]['items'][number];

export function vrfCode(unit: HvacUnit) {
  const v = unit.vrf;
  return v?.number ? systemReference(v.prefix ?? '', String(v.number)) : '';
}
export function vrfRole(unit: HvacUnit) {
  const v = unit.vrf;
  if (!v) return '';
  if (v.principal) return 'Condensador principal';
  return v.outside
    ? 'Condensador'
    : v.outside === false
      ? 'Evaporador'
      : 'Unidad';
}

/** Las pérdidas ya están referidas al inmueble. El promedio usa solo el peso evaluado de este sistema. */
export function vrfSystems(items: Row[]) {
  const buckets = new Map<string, Row[]>();
  for (const item of items) {
    if (!item.unit.vrf) continue;
    const key = item.unit.vrf.id ?? 'unassigned';
    const list = buckets.get(key) ?? [];
    list.push(item);
    buckets.set(key, list);
  }
  return Array.from(buckets, ([id, rows]) => {
    const first = rows[0].unit;
    const weight = rows.reduce((n, i) => n + i.weight, 0);
    const assessed = rows.filter(i => i.weight > 0);
    const issues = assessed.filter(i => (i.unit.score ?? 100) < 100);
    const outside = rows.filter(i => i.unit.vrf?.outside).length;
    const inside = rows.filter(i => i.unit.vrf?.outside === false).length;
    const counts = [
      outside &&
        outside + ' ' + (outside === 1 ? 'condensador' : 'condensadores'),
      inside && inside + ' ' + (inside === 1 ? 'evaporador' : 'evaporadores'),
    ]
      .filter(Boolean)
      .join(' · ');
    return {
      id,
      rows,
      number: first.vrf?.number,
      name: vrfCode(first) || (first.vrf?.id ? 'Sistema VRV' : 'Sin asignar'),
      counts,
      assessed: assessed.length,
      issues: issues.length,
      blocked: assessed.some(i => i.unit.vrf?.blocked),
      score: weight
        ? assessed.reduce((sum, i) => sum + i.weight * (i.unit.score ?? 0), 0) /
          weight
        : null,
      loss: weight ? assessed.reduce((sum, i) => sum + (i.loss ?? 0), 0) : null,
    };
  }).sort(
    (a, b) =>
      (b.loss ?? -1) - (a.loss ?? -1) ||
      (a.number ?? Infinity) - (b.number ?? Infinity),
  );
}
export type VrfSystemResult = ReturnType<typeof vrfSystems>[number];
