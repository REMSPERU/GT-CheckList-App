export const earliestChecklistDate = '2000-01-01';
// Keep bookmarked ranges readable after retiring the quick filters.
const ranges = ['day', '7', '15', '30', '90'] as const;
export type ChecklistRange = (typeof ranges)[number] | 'custom';
export interface ChecklistPeriod {
  from: string;
  to: string;
  range: ChecklistRange;
}

const lima = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Lima' });
export const limaDay = (now = new Date()) => lima.format(now);

export function shiftDay(day: string, count: number) {
  return new Date(Date.parse(day) + count * 86400000)
    .toISOString()
    .slice(0, 10);
}

export function validDay(day: string) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(day) &&
    day >= earliestChecklistDate &&
    Number.isFinite(Date.parse(day)) &&
    shiftDay(day, 0) === day
  );
}

export function periodEnding(
  range: ChecklistRange,
  to: string,
  start?: string,
): ChecklistPeriod {
  let from = to;
  if (range === 'custom') {
    if (!start || !validDay(start) || start > to || start < shiftDay(to, -365))
      return { from: to, to, range: 'day' };
    from = start;
  } else if (range !== 'day') from = shiftDay(to, 1 - Number(range));
  return {
    from: from < earliestChecklistDate ? earliestChecklistDate : from,
    to,
    range,
  };
}

export function readPeriod(query: URLSearchParams, today: string) {
  const cutoff = query.get('cutoff') ?? '';
  const to = validDay(cutoff) && cutoff <= today ? cutoff : today;
  const raw = query.get('range');
  // Preserve the dates in links saved before the fortnight shortcut was removed.
  if (raw === 'fortnight' || (raw == null && validDay(cutoff))) {
    const from = startOfFortnight(to);
    return periodEnding('custom', to, from);
  }
  const range =
    raw === 'custom' ? 'custom' : (ranges.find(id => id === raw) ?? 'day');
  return periodEnding(range, to, query.get('from') ?? '');
}

export function periodParams(period: ChecklistPeriod, today: string) {
  const params: Record<string, string> = {};
  // Live presets follow midnight. An explicitly chosen interval stays pinned.
  if (period.to !== today || period.range === 'custom')
    params.cutoff = period.to;
  if (period.range !== 'day' || params.cutoff) params.range = period.range;
  if (period.range === 'custom') params.from = period.from;
  return params;
}

/** Primer día de la quincena civil para una fecha ISO de Lima. */
export function startOfFortnight(date: string) {
  return date.slice(0, 8) + (date.slice(8) <= '15' ? '01' : '16');
}
