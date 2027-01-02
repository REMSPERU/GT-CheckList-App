import type { AdminChecklistScheduleFrequency } from '@/types/admin';
export interface Pattern {
  frequency: AdminChecklistScheduleFrequency;
  window_start: string;
  window_end: string;
  occurrences_per_day: number;
  work_days: number[] | null;
  start_date: string;
  end_date: string | null;
  is_active: boolean;
}
export interface ScheduleTarget {
  property_id: string;
  property_name: string;
  equipamento_id: string;
  type_name: string;
  assets: number;
  template: 'general' | 'property' | 'missing';
  rule: (Pattern & { id: string; updated_at: string }) | null;
}
export function status(t: ScheduleTarget, today: string) {
  if (!t.assets) return 'Sin activos';
  if (t.template === 'missing') return 'Sin plantilla';
  if (!t.rule) return 'Sin programación';
  if (!t.rule.is_active) return 'Pausada';
  if (t.rule.end_date && t.rule.end_date < today) return 'Finalizada';
  return t.rule.start_date > today ? 'Próxima' : 'Vigente';
}
export const schedulable = (t: ScheduleTarget) =>
  t.assets > 0 && t.template !== 'missing';
export const sort = (a: string, b: string) =>
  a.localeCompare(b, 'es', { sensitivity: 'base' });

export function groupBy(
  rows: ScheduleTarget[],
  sites: boolean,
  templates: boolean,
) {
  const byId = new Map<
    string,
    { id: string; name: string; rows: ScheduleTarget[]; scheduled: number }
  >();
  for (const t of rows) {
    const id = sites ? t.property_id : t.equipamento_id;
    let g = byId.get(id);
    if (!g) {
      g = {
        id,
        name: sites ? t.property_name : t.type_name,
        rows: [],
        scheduled: 0,
      };
      byId.set(id, g);
    }
    g.rows.push(t);
    if (templates ? t.template === 'property' : t.rule) g.scheduled++;
  }
  return [...byId.values()].sort(
    (a, b) =>
      b.scheduled - a.scheduled ||
      b.rows.length - a.rows.length ||
      sort(a.name, b.name),
  );
}
export function origin(t: ScheduleTarget) {
  return t.template === 'property'
    ? 'Personalizada'
    : t.template === 'general'
      ? 'General'
      : 'Sin plantilla';
}
