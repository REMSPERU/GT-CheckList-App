import type { AdminChecklistScheduleFrequency } from '@/types/admin';
import { getSupabaseClient } from '@/lib/supabase-browser';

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
export async function readScheduleInventory(signal: AbortSignal) {
  const { data, error } = await getSupabaseClient()
    .rpc('checklist_schedule_inventory')
    .abortSignal(signal);
  if (error || !Array.isArray(data))
    throw error ?? new Error('No se pudo leer el inventario.');
  return data as ScheduleTarget[];
}

export interface Change {
  target: ScheduleTarget;
  after: Pattern;
}
export async function applySchedules(changes: Change[]) {
  const p_rows = changes.map(({ target: t, after }) => ({
    ...after,
    property_id: t.property_id,
    equipamento_id: t.equipamento_id,
    assets: t.assets,
    template: t.template,
    id: t.rule?.id ?? null,
    updated_at: t.rule?.updated_at ?? null,
  }));
  const { error, data } = await getSupabaseClient().rpc(
    'apply_checklist_schedule_batch',
    { p_rows },
  );
  if (error || data !== changes.length) {
    if (error?.code === '40001' || error?.code === '23505')
      throw new Error(
        'Cambió una programación o su inventario. Actualiza y revisa la selección.',
      );
    throw new Error(
      'No se pudo confirmar el guardado. Actualiza para verificar las programaciones.',
    );
  }
}

export interface CatalogEntry {
  property_id: string;
  property_name: string;
  equipamento_id: string;
  version: number;
  source: ScheduleTarget['template'];
  general: boolean;
  questions: { id: string; text: string; weight: number }[];
}
export async function readCatalog(
  targets: ScheduleTarget[],
  signal: AbortSignal,
) {
  const { data, error } = await getSupabaseClient()
    .rpc('checklist_template_catalog', {
      p_types: [...new Set(targets.map(t => t.equipamento_id))],
    })
    .abortSignal(signal);
  if (error || !Array.isArray(data))
    throw new Error('No se pudieron cargar las plantillas.');
  return data as CatalogEntry[];
}
export type TemplateChange = Omit<CatalogEntry, 'general' | 'property_name'> & {
  previous: CatalogEntry['questions'];
};
export async function updateTemplates(
  rows: TemplateChange[],
  archive: boolean,
) {
  const { data, error } = await getSupabaseClient().rpc(
    'apply_checklist_template_batch',
    { p_rows: rows, p_archive: archive },
  );
  if (
    error?.code === 'P0015' ||
    (error?.code === 'P0001' &&
      /^(Revisa|Desactiva|La plantilla)/.test(error.message))
  )
    throw new Error(error.message);
  if (error || data !== rows.length)
    throw new Error(
      'No se guardaron las plantillas. Actualiza la selección y vuelve a intentarlo.',
    );
}
export async function removeSchedules(targets: ScheduleTarget[]) {
  const p_rows = targets.map(({ property_id, equipamento_id, rule }) => ({
    property_id,
    equipamento_id,
    id: rule?.id,
    updated_at: rule?.updated_at,
  }));
  const { data, error } = await getSupabaseClient().rpc(
    'remove_checklist_schedule_batch',
    { p_rows },
  );
  if (error || data !== targets.length)
    throw new Error(
      'No se pudieron eliminar las programaciones. Actualiza la selección.',
    );
}
