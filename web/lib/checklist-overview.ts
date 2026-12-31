import type {
  ChecklistWindow,
  VrfObligation,
  PortfolioType,
  Counts,
} from '@/services/admin/checklist-compliance.service';

function empty(): Counts {
  return { on_time: 0, late: 0, pending: 0, overdue: 0 };
}
function add(counts: Counts, row: Counts) {
  counts.on_time += row.on_time;
  counts.late += row.late;
  counts.overdue += row.overdue;
  counts.pending += row.pending;
}
export function done(counts: Counts) {
  return counts.on_time + counts.late;
}
export function total(counts: Counts) {
  return done(counts) + counts.pending + counts.overdue;
}

export function checklistCompletion(counts: Counts) {
  const planned = total(counts);
  return planned ? (100 * done(counts)) / planned : 0;
}

export interface ChecklistTypeGroup {
  key: string;
  periods: PortfolioType[];
  counts: Counts;
}

export function groupChecklistPeriods(rows: PortfolioType[]) {
  const groups = new Map<string, ChecklistTypeGroup>();
  for (const row of rows) {
    const key = JSON.stringify([
      row.property_id,
      row.system_id,
      row.category,
      row.component,
    ]);
    let group = groups.get(key);
    if (!group) {
      group = { key, periods: [], counts: empty() };
      groups.set(key, group);
    }
    group.periods.push(row);
    // Un activo puede tener varias obligaciones en el rango.
    add(group.counts, row);
  }
  for (const { periods } of groups.values()) {
    periods.sort(
      (a, b) =>
        b.period_start.localeCompare(a.period_start) ||
        a.frequency.localeCompare(b.frequency),
    );
  }
  return [...groups.values()].sort(
    (a, b) =>
      b.counts.pending - a.counts.pending ||
      b.counts.overdue - a.counts.overdue ||
      a.periods[0].category.localeCompare(b.periods[0].category, 'es') ||
      a.periods[0].property_name.localeCompare(
        b.periods[0].property_name,
        'es',
      ) ||
      a.key.localeCompare(b.key),
  );
}

export type SystemSlot = VrfObligation & {
  deadline: string;
  period_start: string;
};
interface Breakdown {
  windows?: ChecklistWindow[];
  systems?: SystemSlot[];
  name: string;
  counts: Counts;
}
export interface Category extends Breakdown {
  children: Map<string, Breakdown>;
}

export function windowKey(row: ChecklistWindow) {
  return JSON.stringify([
    row.specialty,
    row.category,
    row.component,
    row.frequency,
    row.period_start,
    row.deadline,
  ]);
}

export function summarizeChecklists(rows: ChecklistWindow[]) {
  const all = empty(),
    closed = empty();
  const categories = new Map<string, Category>();
  const pending: ChecklistWindow[] = [];
  for (const row of rows) {
    add(all, row);
    // A completed checklist can still be in an open cycle.
    if (row.closed) add(closed, row);
    if (row.pending) pending.push(row);
    let parent = categories.get(row.specialty);
    if (!parent) {
      parent = { name: row.specialty, counts: empty(), children: new Map() };
      categories.set(row.specialty, parent);
    }
    add(parent.counts, row);
    let sub = parent.children.get(row.category);
    if (!sub) {
      sub = { name: row.category, counts: empty() };
      parent.children.set(row.category, sub);
    }
    (sub.windows ??= []).push(row);
    if (row.vrf_systems?.length) {
      const list = (sub.systems ??= []);
      for (const system of row.vrf_systems) {
        for (const item of system)
          list.push({
            ...item,
            deadline: row.deadline,
            period_start: row.period_start,
          });
      }
    }
    add(sub.counts, row);
  }
  // For the same deadline, surface work already started, then the largest backlogs.
  pending.sort(
    (a, b) =>
      a.deadline.localeCompare(b.deadline) ||
      Number(done(b) > 0) - Number(done(a) > 0) ||
      b.pending - a.pending ||
      a.category.localeCompare(b.category, 'es'),
  );
  return {
    all,
    closed,
    pending,
    categories: [...categories.values()].sort(
      (a, b) =>
        b.counts.overdue - a.counts.overdue ||
        b.counts.pending - a.counts.pending ||
        a.name.localeCompare(b.name, 'es'),
    ),
  };
}

export type ChecklistSummary = ReturnType<typeof summarizeChecklists>;
