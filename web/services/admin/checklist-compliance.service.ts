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

export interface VrfTarget {
  num: number;
  removed: boolean;
  outside?: number;
  inside?: number;
  response?: string;
  submitted?: string;
}
export interface VrfObligation extends VrfTarget {
  seq: number;
  code: string;
  status: Status;
}
export interface PortfolioType extends Counts, Scope {
  is_vrf?: boolean;
  period_start: string;
  period_end: string;
  category: string;
  component: string | null;
  frequency: string;
  assets: number;
}

export interface DailyProgress {
  day: string;
  assets: number;
  completed: number;
}
export interface ComplianceItem extends Scope {
  vrf?: VrfTarget | null;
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
  contributions?: { id: string; name: string; completed: number }[];
  groups: Group[];
  types: PortfolioType[];
  days: DailyProgress[];
  properties: Option[];
  systems: Option[];
  count: number;
  items: ComplianceItem[];
}

export interface ComplianceFilters {
  assetType?: string;
  auditors?: string[];
  technicians?: string[];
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
  scoped = false,
  detail?: PortfolioType,
): Promise<ComplianceReport> {
  const { data, error } = await db
    .rpc(
      !scoped
        ? 'get_checklist_portfolio'
        : filters.assetType
          ? 'get_property_checklist_report_scoped'
          : 'get_property_checklist_report',
      {
        p_from: filters.from,
        ...(scoped && filters.assetType && { p_asset_type: filters.assetType }),
        p_to: filters.to,
        ...(!scoped &&
          filters.auditors?.length && { p_auditors: filters.auditors }),
        ...(!scoped &&
          filters.technicians?.length && {
            p_technicians: filters.technicians,
          }),
        p_property: (detail ? detail.property_id : filters.property) || null,
        p_system: (detail ? detail.system_id : filters.system) || null,
        p_frequency: (detail ? detail.frequency : filters.frequency) || null,
        ...(detail && {
          p_detail: {
            category: detail.category,
            component: detail.component,
            period_start: detail.period_start,
          },
        }),
        p_status: filters.status || null,
        p_day: filters.day || null,
        p_page: filters.page,
        p_code: filters.code || null,
      },
    )
    .abortSignal(signal);
  if (error || !data) throw error ?? new Error('Consulta sin resultado');
  return {
    contributions: data.contributions ?? [],
    groups: data.groups ?? [],
    types: data.types ?? [],
    days: data.days ?? [],
    properties: data.properties ?? [],
    systems: data.systems ?? [],
    count: data.count,
    items: data.items ?? [],
  };
}

export interface ChecklistWindow extends Counts {
  specialty: string;
  category: string;
  component: string | null;
  frequency: string;
  period_start: string;
  deadline: string;
  closed: boolean;
  pending_assets: {
    root_id: string;
    code: string | null;
    vrf?: VrfTarget | null;
  }[];
  vrf_systems?: VrfObligation[][] | null;
}

export interface HistoryCatalogItem {
  system_id: string;
  specialty: string;
  type_id: string;
  name: string;
}
export interface HistoryReport {
  catalog: HistoryCatalogItem[];
  days: ChecklistDay[];
}
export interface PropertyChecklistOverview {
  scope?: HistoryReport;
  revision?: number | null;
  groups: ChecklistWindow[];
  as_of: string;
}

export interface ChecklistDay extends Counts {
  versions?: (Counts & { revision: number })[] | null;
  day: string;
  revision: number;
  recalculations: number;
  working_day: boolean;
  has_activity: boolean;
}

export interface ChecklistRevision extends Counts {
  revision: number;
  computed: string;
  technician: string | null;
  location: string | null;
  observed: number | null;
  correction: {
    reason: 'late_sync';
    response: string;
    code: string | null;
    root_id: string;
    submitted: string;
    received: string;
    technician: string | null;
    batch: string | null;
  } | null;
}

/** Only fetch the audit trail when the user asks for a recalculated day. */
export async function getPropertyChecklistRevisions(
  db: SupabaseClient,
  property: string,
  day: string,
  signal: AbortSignal,
): Promise<ChecklistRevision[]> {
  const { data, error } = await db
    .rpc('get_property_checklist_revisions', {
      p_property: property,
      p_day: day,
    })
    .abortSignal(signal);
  if (error || !Array.isArray(data) || !data.length)
    throw error ?? new Error('Consulta sin resultado');
  return data;
}

/** Returns one row per day with a checklist window, in Lima calendar order. */
export async function getPropertyChecklistHistory(
  db: SupabaseClient,
  property: string,
  from: string,
  to: string,
  signal: AbortSignal,
  specialty: string,
  assetType: string,
): Promise<HistoryReport> {
  const { data, error } = await db
    .rpc('get_property_checklist_history_scoped', {
      p_specialty: specialty || null,
      p_asset_type: assetType || null,
      p_property: property,
      p_from: from,
      p_to: to,
    })
    .abortSignal(signal);
  if (error || !Array.isArray(data?.days))
    throw error ?? new Error('Consulta sin resultado');
  return data;
}

export async function getPropertyChecklistOverview(
  db: SupabaseClient,
  property: string,
  from: string,
  to: string,
  signal: AbortSignal,
  specialty: string,
  assetType: string,
): Promise<PropertyChecklistOverview> {
  const filtered = !!(specialty || assetType);
  const [{ data, error }, scope] = await Promise.all([
    db
      .rpc(
        filtered
          ? 'get_property_checklist_overview_scoped'
          : 'get_property_checklist_overview',
        {
          ...(filtered && {
            p_specialty: specialty || null,
            p_asset_type: assetType || null,
          }),
          p_property: property,
          p_from: from,
          p_to: to,
        },
      )
      .abortSignal(signal),
    filtered
      ? getPropertyChecklistHistory(
          db,
          property,
          from,
          to,
          signal,
          specialty,
          assetType,
        )
      : undefined,
  ]);
  if (error || !data) throw error ?? new Error('Consulta sin resultado');
  return scope
    ? { ...data, scope, revision: from === to ? scope.days[0]?.revision : null }
    : data;
}
