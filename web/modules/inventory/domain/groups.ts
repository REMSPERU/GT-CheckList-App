import type { Asset, Group } from './types';
export function status(a: Asset) {
  if (a.state === 'Programadas') return 'Programadas';
  if (a.state === 'Bajas') return 'Ejecutadas';
  return a.events?.[0]?.action === 'Reactivación'
    ? 'Reactivadas'
    : a.events?.length
      ? 'Canceladas'
      : '';
}
export const group = (rows: Group[], key: 'site' | 'cat' | 'type') => {
  const map = new Map<string, number>();
  for (const a of rows) map.set(a[key], (map.get(a[key]) || 0) + a.count);
  return Array.from(map, ([name, count]) => ({ name, key: name, count })).sort(
    (a, b) => b.count - a.count || a.name.localeCompare(b.name, 'es'),
  );
};

interface HistoryFilters {
  from: string;
  to: string;
  person: string;
  reason: string;
}

export function filterHistory(
  records: Asset[],
  { from, to, person, reason }: HistoryFilters,
) {
  return records
    .filter(a => {
      const e = a.events?.[0],
        day = e?.date.slice(0, 10);
      return (
        (!from || (day && day >= from)) &&
        (!to || (day && day <= to)) &&
        (!person || e?.actor === person) &&
        (!reason || e?.reason === reason)
      );
    })
    .sort(
      (a, b) =>
        (b.events?.[0]?.date || '').localeCompare(a.events?.[0]?.date || '') ||
        (b.events?.[0]?.timestamp || '').localeCompare(
          a.events?.[0]?.timestamp || '',
        ),
    );
}
