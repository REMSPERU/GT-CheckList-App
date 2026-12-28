import { withLocation, type Group } from './catalog';
import type { Asset } from './types';

/** Los inactivos ya vienen en el resumen, sin eventos administrativos. */
export function assignedSummary(
  summary: { groups: Group[]; records: Asset[] },
  state: string,
) {
  if (state !== 'Inactivos')
    return { groups: summary.groups, records: [] as Asset[], actor: '' };
  const groups = new Map<string, Group>();
  for (const row of summary.records) {
    const a = withLocation(row);
    const key = JSON.stringify([a.siteId, a.cat, a.type]);
    const group: Group = groups.get(key) ?? {
      siteId: a.siteId,
      site: a.site,
      cat: a.cat,
      type: a.type,
      kind: null,
      count: 0,
      assigned: [],
    };
    group.assigned?.push(a);
    group.count++;
    groups.set(key, group);
  }
  return { groups: [...groups.values()], records: [] as Asset[], actor: '' };
}
