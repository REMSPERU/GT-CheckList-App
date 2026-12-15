import type { SupabaseClient } from '@supabase/supabase-js';

export const complianceStatuses = {
  on_time: 'A tiempo',
  late: 'Fuera de plazo',
  pending: 'Pendiente',
  overdue: 'Vencido',
} as const;

export type Status = keyof typeof complianceStatuses;
export type Counts = Record<Status, number>;
interface Scope {
  property_id: string;
  property_name: string;
  system_id: string;
  specialty: string;
}
export type Group = Counts & Scope;

export interface DailyProgress {
  day: string;
  assets: number;
  completed: number;
}
export interface ComplianceItem extends Scope {
  code: string | null;
  category: string;
  component: string | null;
  root_id: string;
  asset_id: string;
  period_start: string;
  deadline: string;
  frequency: string;
  seq: number;
  response_id: string | null;
  submitted: string | null;
  status: Status;
}
interface Option {
  value: string;
  label: string;
}
export interface ComplianceReport {
  groups: Group[];
  days: DailyProgress[];
  properties: Option[];
  systems: Option[];
  count: number;
  items: ComplianceItem[];
}

export interface ComplianceFilters {
  from: string;
  to: string;
  property: string;
  system: string;
  frequency: string;
  status: string;
  day: string;
  page: number;
  code: string;
}

export async function getChecklistCompliance(
  db: SupabaseClient,
  filters: ComplianceFilters,
  signal: AbortSignal,
): Promise<ComplianceReport> {
  const { data, error } = await db
    .rpc('get_checklist_compliance', {
      p_from: filters.from,
      p_to: filters.to,
      p_property: filters.property || null,
      p_system: filters.system || null,
      p_frequency: filters.frequency || null,
      p_status: filters.status || null,
      p_day: filters.day || null,
      p_page: filters.page,
      p_code: filters.code || null,
    })
    .abortSignal(signal);
  if (error || !data) throw error ?? new Error('Consulta sin resultado');
  return {
    groups: data.groups ?? [],
    days: data.days ?? [],
    properties: data.properties ?? [],
    systems: data.systems ?? [],
    count: data.count,
    items: data.items ?? [],
  };
}
