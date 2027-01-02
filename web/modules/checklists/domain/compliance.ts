export const complianceStatuses = {
  on_time: 'A tiempo',
  late: 'Fuera de plazo',
  pending: 'Pendiente',
  overdue: 'Vencido',
} as const;

export type Status = keyof typeof complianceStatuses;
export type Counts = Record<Status, number>;
export interface Scope {
  property_id: string;
  property_name: string;
  system_id: string;
  specialty: string;
}
export type Group = Counts & Scope;

export const statuses = Object.keys(complianceStatuses) as Status[];
export function groupByProperty(groups: Group[]) {
  const sites = new Map<
    string,
    { name: string; counts: Counts; rows: Group[] }
  >();
  for (const row of groups) {
    const site = sites.get(row.property_id) ?? {
      name: row.property_name,
      counts: { on_time: 0, late: 0, pending: 0, overdue: 0 },
      rows: [] as Group[],
    };
    for (const status of statuses) site.counts[status] += row[status];
    site.rows.push(row);
    sites.set(row.property_id, site);
  }
  return sites;
}
