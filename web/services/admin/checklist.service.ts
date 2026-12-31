import { collectPages } from './collect-pages';
import type { SupabaseClient } from '@supabase/supabase-js';

import type {
  AdminChecklistQuestionRow,
  AdminChecklistQuestionCreateInput,
  AdminChecklistQuestionUpdateInput,
  AdminChecklistResponseFilterOptions,
  AdminChecklistResponseFilters,
  AdminChecklistResponseRow,
  AdminChecklistScheduleProgress,
  AdminChecklistScheduleEquipmentItem,
  AdminChecklistScheduleFrequency,
  AdminChecklistScheduleRow,
  AdminPropertyRow,
  AdminEquipmentTypeRow,
  AdminChecklistScheduleUpsertInput,
  AdminChecklistWorkdayConfigRow,
  AdminChecklistWorkdayExceptionRow,
  AdminPaginatedResult,
} from '@/types/admin';

import {
  type ChecklistQuestionQueryRow,
  type ChecklistResponseQueryRow,
} from './admin-query-helpers';
import { getChecklistResponseLocations } from './checklist-locations.service';
import {
  propertyChecklistGroups,
  type ChecklistAsset,
} from '@/lib/checklist-components';
import { listAdminEquipmentTypes } from './equipment-types.service';

interface ChecklistScheduleQueryRow {
  id: string;
  property_id: string;
  equipamento_id: string;
  frequency: AdminChecklistScheduleFrequency;
  occurrences_per_day: number;
  execution_range_days: number;
  window_start: string;
  window_end: string;
  timezone: string;
  start_date: string | null;
  end_date: string | null;
  is_active: boolean;
  work_days: number[] | null;
  updated_at: string | null;
}

interface ChecklistScheduleProgressEquipmentRow {
  id: string;
  codigo: string | null;
  ubicacion: string | null;
  detalle_ubicacion: string | null;
}

interface ChecklistScheduleProgressResponseRow {
  equipo_id: string | null;
  submitted_at: string | null;
}

const GLOBAL_WORKDAY_CONFIG_ID = '00000000-0000-0000-0000-000000000001';
const SCHEDULE_COLUMNS =
  'id, property_id, equipamento_id, frequency, occurrences_per_day, execution_range_days, window_start, window_end, timezone, start_date, end_date, is_active, work_days, updated_at';

function parseLocalDate(value: string) {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day);
}

function formatLocalDate(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getTodayInLimaDate() {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Lima',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const year = parts.find(part => part.type === 'year')?.value ?? '1970';
  const month = parts.find(part => part.type === 'month')?.value ?? '01';
  const day = parts.find(part => part.type === 'day')?.value ?? '01';

  return parseLocalDate(`${year}-${month}-${day}`);
}

function addDays(date: Date, days: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function diffDays(from: Date, to: Date) {
  const fromUtc = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate());
  const toUtc = Date.UTC(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.floor((toUtc - fromUtc) / (24 * 60 * 60 * 1000));
}

function getMonthlyTarget(anchor: Date, reference: Date) {
  const lastDay = new Date(
    reference.getFullYear(),
    reference.getMonth() + 1,
    0,
  ).getDate();
  return new Date(
    reference.getFullYear(),
    reference.getMonth(),
    Math.min(anchor.getDate(), lastDay),
  );
}

function getSchedulePeriodForToday(input: {
  frequency: AdminChecklistScheduleFrequency;
  startDate: string | null;
  executionRangeDays: number;
}) {
  const today = getTodayInLimaDate();
  const anchor = input.startDate ? parseLocalDate(input.startDate) : today;
  const rangeDays = input.executionRangeDays || 1;

  if (today < anchor) {
    return {
      periodStart: formatLocalDate(anchor),
      periodEnd: formatLocalDate(addDays(anchor, rangeDays - 1)),
    };
  }

  if (input.frequency === 'DIARIA') {
    return {
      periodStart: formatLocalDate(today),
      periodEnd: formatLocalDate(today),
    };
  }

  if (input.frequency === 'MENSUAL') {
    const candidates = [-1, 0, 1]
      .map(offset =>
        getMonthlyTarget(
          anchor,
          new Date(today.getFullYear(), today.getMonth() + offset, 1),
        ),
      )
      .filter(target => target >= anchor)
      .sort((a, b) => b.getTime() - a.getTime());
    const currentTarget = candidates.find(target => {
      const end = addDays(target, rangeDays - 1);
      return today >= target && today <= end;
    });
    const fallbackTarget =
      candidates.find(target => target <= today) ??
      candidates[candidates.length - 1] ??
      anchor;
    const target = currentTarget ?? fallbackTarget;

    return {
      periodStart: formatLocalDate(target),
      periodEnd: formatLocalDate(addDays(target, rangeDays - 1)),
    };
  }

  const cycleDays =
    input.frequency === 'INTERDIARIA'
      ? 2
      : input.frequency === 'SEMANAL'
        ? 7
        : 15;
  const daysFromAnchor = Math.max(0, diffDays(anchor, today));
  const target = addDays(
    anchor,
    Math.floor(daysFromAnchor / cycleDays) * cycleDays,
  );

  return {
    periodStart: formatLocalDate(target),
    periodEnd: formatLocalDate(addDays(target, rangeDays - 1)),
  };
}

export async function listAdminChecklistQuestions(
  supabase: SupabaseClient,
  equipamentoId?: string,
): Promise<AdminChecklistQuestionRow[]> {
  const equipmentTypes = await listAdminEquipmentTypes(supabase);
  const equipmentTypesById = new Map(
    equipmentTypes.map(item => [item.id, item]),
  );

  const rows: ChecklistQuestionQueryRow[] = [];
  const pageSize = 500;
  // Components have their own question sets. Don't truncate them in the full catalog.
  for (let from = 0; ; from += pageSize) {
    let query = supabase
      .from('preguntas_equipamento')
      .select(
        'id, equipamento_id, pregunta, orden, activa, ponderado, updated_at',
      )
      .order('orden')
      .order('id');
    if (equipamentoId) query = query.eq('equipamento_id', equipamentoId);
    const { data, error } = await query.range(from, from + pageSize - 1);
    if (error) throw error;
    rows.push(...(data ?? []));
    if (!data || data.length < pageSize) break;
  }

  return rows.map(item => {
    const equipmentType = equipmentTypesById.get(item.equipamento_id);

    return {
      id: item.id,
      equipamento_id: item.equipamento_id,
      systemName: equipmentType?.systemName ?? 'Sin especialidad',
      equipmentName: equipmentType?.nombre ?? 'Sin tipo',
      pregunta: item.pregunta,
      orden: item.orden,
      activa: item.activa,
      ponderado: item.ponderado,
      updated_at: item.updated_at,
    };
  });
}

export function responseSearchTerm(search: string) {
  return search
    .trim()
    .replace(/[(),"]/g, ' ')
    .replace(/[%_]/g, '\\$&');
}

function checklistResponseQuery<Columns extends string>(
  supabase: SupabaseClient,
  columns: Columns,
  filters: Omit<AdminChecklistResponseFilters, 'page' | 'pageSize'>,
) {
  let query = supabase
    .from('checklist_response')
    .select(columns, { count: 'exact' });
  if (filters.order === 'az' || filters.order === 'za')
    query = query.order('equipo_codigo', {
      ascending: filters.order === 'az',
      nullsFirst: false,
    });
  if (filters.order === 'asc' || filters.order === 'desc')
    query = query.order('response_percentage', {
      ascending: filters.order === 'asc',
      nullsFirst: false,
    });
  query = query
    .order('submitted_at', {
      ascending: filters.order === 'oldest',
      nullsFirst: false,
    })
    .order('id', { ascending: false });

  if (filters.assetId) {
    query = query.eq('equipo_id', filters.assetId);
  }
  if (filters.equipamentoId) {
    query = query.eq('equipamento_id', filters.equipamentoId);
  }
  if (filters.equipmentTypeIds) {
    query = query.in('equipamento_id', filters.equipmentTypeIds);
  }

  if (filters.buildingName) {
    query = query.eq('building_name', filters.buildingName);
  }

  if (filters.reviewStatus === 'observed') {
    query = query.gt('total_observed', 0);
  }

  if (filters.reviewStatus === 'photos') {
    query = query.gt('total_photos', 0);
  }

  if (filters.search?.trim()) {
    const term = responseSearchTerm(filters.search);
    query = query.or(
      [
        `building_name.ilike.%${term}%`,
        `equipamento_nombre.ilike.%${term}%`,
        `equipo_codigo.ilike.%${term}%`,
        `frequency.ilike.%${term}%`,
      ].join(','),
    );
  }

  return query;
}

export type ResponseFilter =
  | 'all'
  | 'observed'
  | 'down'
  | 'reserve'
  | 'normal'
  | 'noted'
  | 'none';

export interface PropertyResponseFilters {
  propertyId: string;
  page: number;
  search: string;
  technician: string;
  category?: string;
  order?: string;
  equipmentType?: string;
  day?: string;
  hour?: number | null;
  from: string;
  to: string;
  status: ResponseFilter;
  photos: boolean;
}

export interface RepeatSignal {
  building: string;
  site: string;
  equipo_id: string;
  code: string;
  topic: string;
  n: number;
  kind: string;
  episode: number;
  previous_recovery: string | null;
  events: { at: string; id: string; note: string | null; recovered: boolean }[];
}
interface PropertyResponsePage {
  repeats?: RepeatSignal[];
  equipmentTypes?: { id: string; name: string }[];
  total: number;
  photoCount: number;
  firstAt: string | null;
  lastAt: string | null;
  technicianCount: number;
  counts: Record<ResponseFilter, number>;
  days: { day: string; count: number }[];
  hours: { hour: number; count: number }[];
  categories: { id: string; name: string }[];
  technicians: { id: string; name: string }[];
  items: ChecklistResponseQueryRow[];
}

async function readPropertyResponses(
  supabase: SupabaseClient,
  args: { p_property: string } & Record<string, unknown>,
  includeLocation: boolean,
  signal?: AbortSignal,
) {
  const query = supabase.rpc('get_property_checklist_responses', args);
  if (signal) query.abortSignal(signal);
  const { data, error } = await query;
  if (error || !data) throw error ?? new Error('Consulta sin resultado');

  const { items: rows, ...page } = data as PropertyResponsePage;
  const names = new Map(
    page.technicians.map(author => [author.id, author.name]),
  );
  const items = rows.map(row => ({
    ...mapChecklistResponse(row),
    user_created_name: names.get(row.user_created ?? '') ?? null,
  }));
  await Promise.all([
    hydrateAnswerWeights(supabase, items),
    includeLocation && attachChecklistLocations(supabase, items),
  ]);
  const from = typeof args.p_from === 'string' ? args.p_from : '';
  const to = typeof args.p_to === 'string' ? args.p_to : '';
  const calendarDays = page.days;
  const days =
    from || to
      ? calendarDays.filter(
          ({ day }) => (!from || day >= from) && (!to || day <= to),
        )
      : calendarDays;
  return { ...page, items, calendarDays, days };
}

/** Page, full-filter counts and timeline for one property. */
export function listPropertyResponses(
  supabase: SupabaseClient,
  filters: PropertyResponseFilters,
  includeLocation: boolean,
  signal: AbortSignal,
) {
  return readPropertyResponses(
    supabase,
    {
      p_property: filters.propertyId,
      p_page: filters.page,
      p_search: filters.search.trim() || null,
      p_technician: filters.technician || null,
      p_category: filters.category || null,
      p_order: filters.order || 'recent',
      p_type: filters.equipmentType || null,
      p_repeats: true,
      p_day: filters.day || null,
      p_hour: filters.hour ?? null,
      p_from: filters.from || null,
      p_to: filters.to || null,
      p_status: filters.status,
      p_photos: filters.photos,
    },
    includeLocation,
    signal,
  );
}

/** Apply the same ownership check as the list even if the property was renamed. */
export async function getPropertyChecklistResponseById(
  supabase: SupabaseClient,
  propertyId: string,
  responseId: string,
  includeLocation = false,
): Promise<AdminChecklistResponseRow | null> {
  const { items } = await readPropertyResponses(
    supabase,
    { p_property: propertyId, p_response: responseId },
    includeLocation,
  );
  return items[0] ?? null;
}

function nextMidnight(day: string) {
  return formatLocalDate(addDays(parseLocalDate(day), 1)) + 'T00:00:00-05:00';
}

export async function listAdminChecklistResponses(
  supabase: SupabaseClient,
  filters: AdminChecklistResponseFilters & {
    submittedDay?: string;
    submittedHour?: number | null;
    fromDay?: string;
    toDay?: string;
  },
  includeLocation = false,
  signal?: AbortSignal,
): Promise<AdminPaginatedResult<AdminChecklistResponseRow>> {
  if (filters.equipmentTypeIds?.length === 0) return { items: [], total: 0 };

  const from = (filters.page - 1) * filters.pageSize;
  const to = from + filters.pageSize - 1;
  const query = checklistResponseQuery(
    supabase,
    `
      id,
      client_submission_id,
      user_created,
      submitted_at,
      created_at,
      form_started_at,
      first_interaction_at,
      duration_seconds,
      interaction_count,
      equipo_id,
      building_name,
      equipamento_nombre,
      equipo_codigo,
      frequency,
      period_start,
      total_questions,
      total_ok,
      total_observed,
      total_photos,
      evidencia_general_fotos,
      respuestas_json
    `,
    filters,
  );
  if (signal) query.abortSignal(signal);
  if (filters.fromDay && filters.toDay && !filters.submittedDay) {
    query
      .gte('submitted_at', filters.fromDay + 'T00:00:00-05:00')
      .lt('submitted_at', nextMidnight(filters.toDay));
  }
  if (filters.submittedDay) {
    const day = filters.submittedDay;
    const hour = filters.submittedHour;
    if (hour == null)
      query
        .gte('submitted_at', day + 'T00:00:00-05:00')
        .lt('submitted_at', nextMidnight(day));
    else {
      const start = Date.parse(day + 'T00:00:00-05:00') + hour * 3600000;
      query
        .gte('submitted_at', new Date(start).toISOString())
        .lt('submitted_at', new Date(start + 3600000).toISOString());
    }
  }

  const { data, error, count } = await query.range(from, to);
  if (error) throw error;

  const items = ((data ?? []) as ChecklistResponseQueryRow[]).map(
    mapChecklistResponse,
  );
  await Promise.all([
    hydrateAnswerWeights(supabase, items),
    attachAuthors(supabase, items),
    includeLocation && attachChecklistLocations(supabase, items),
  ]);

  return {
    items,
    total: count ?? 0,
  };
}

export async function listAdminChecklistSchedules(
  supabase: SupabaseClient,
  properties: AdminPropertyRow[],
  equipmentTypes: AdminEquipmentTypeRow[],
  property?: AdminPropertyRow,
): Promise<AdminChecklistScheduleRow[]> {
  const propertiesById = new Map(
    (property ? [property] : properties).map(item => [item.id, item]),
  );
  const equipmentTypesById = new Map(
    equipmentTypes.map(item => [item.id, item]),
  );
  const rules: ChecklistScheduleQueryRow[] = [];
  const size = 1000;
  while (true) {
    let query = supabase.from('checklist_schedules').select(SCHEDULE_COLUMNS);
    if (property) query = query.eq('property_id', property.id);
    const { data, error } = await query
      .order('updated_at', { ascending: false })
      .order('id')
      .range(rules.length, rules.length + size - 1);
    if (error) throw error;
    rules.push(...((data ?? []) as ChecklistScheduleQueryRow[]));
    if (!data || data.length < size) break;
  }

  const visible = rules.filter(row => propertiesById.has(row.property_id));
  const sites = [...new Set(visible.map(row => row.property_id))];
  const targets = new Map<string, { count: number; category?: string }>();
  // Read only scheduled sites. Apply the same parent and component rules as the property editor.
  for (let i = 0; i < sites.length; i += 24) {
    const assets = new Map<string, ChecklistAsset[]>();
    for (let offset = 0; ; offset += size) {
      const { data, error } = await supabase
        .from('equipos')
        .select('id, id_property, id_equipamento, estatus, checklist_parent_id')
        .in('id_property', sites.slice(i, i + 24))
        .order('id')
        .range(offset, offset + size - 1);
      if (error) throw error;
      for (const row of data ?? []) {
        const list = assets.get(row.id_property) ?? [];
        list.push({ ...row, codigo: null });
        assets.set(row.id_property, list);
      }
      if (!data || data.length < size) break;
    }
    for (const [site, rows] of assets) {
      for (const group of propertyChecklistGroups(rows, equipmentTypes)) {
        for (const target of group.targets) {
          const key = site + ':' + target.id;
          targets.set(key, {
            count: (targets.get(key)?.count ?? 0) + target.assets.size,
            category: equipmentTypesById.get(group.value)?.systemName,
          });
        }
      }
    }
  }

  return visible.map(item => {
    const property = propertiesById.get(item.property_id);
    const target = targets.get(item.property_id + ':' + item.equipamento_id);
    const equipmentType = equipmentTypesById.get(item.equipamento_id);

    return {
      id: item.id,
      property_id: item.property_id,
      equipamento_id: item.equipamento_id,
      propertyName: property?.name ?? 'Inmueble sin nombre',
      equipmentName: equipmentType?.nombre ?? 'Tipo sin nombre',
      systemName:
        target?.category ?? equipmentType?.systemName ?? 'Sin categoría',
      frequency: item.frequency,
      occurrences_per_day: item.occurrences_per_day,
      execution_range_days: item.execution_range_days ?? 1,
      window_start: item.window_start,
      window_end: item.window_end,
      timezone: item.timezone,
      start_date: item.start_date,
      end_date: item.end_date,
      is_active: item.is_active,
      work_days: item.work_days ?? null,
      updated_at: item.updated_at,
      equipmentCount: target?.count ?? 0,
    };
  });
}

export async function deleteAdminChecklistSchedule(
  supabase: SupabaseClient,
  propertyId: string,
  scheduleId: string,
): Promise<void> {
  const { data, error } = await supabase
    .from('checklist_schedules')
    .delete()
    .eq('property_id', propertyId)
    .eq('id', scheduleId)
    .select('id')
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data)
    throw new Error('La programación ya no existe o no pudo eliminarse.');
}

export async function getAdminChecklistSchedule(
  supabase: SupabaseClient,
  propertyId: string,
  equipamentoId: string,
  signal: AbortSignal,
): Promise<ChecklistScheduleQueryRow | null> {
  const { data, error } = await supabase
    .from('checklist_schedules')
    .select(SCHEDULE_COLUMNS)
    .eq('property_id', propertyId)
    .eq('equipamento_id', equipamentoId)
    .abortSignal(signal)
    .maybeSingle<ChecklistScheduleQueryRow>();

  if (error) throw error;
  return data;
}

export async function getAdminChecklistTemplateAvailability(
  supabase: SupabaseClient,
  propertyId: string,
  equipamentoId: string,
  signal: AbortSignal,
) {
  const { data: template, error: templateError } = await supabase
    .from('current_checklist_property_templates')
    .select('version')
    .eq('property_id', propertyId)
    .eq('equipamento_id', equipamentoId)
    .abortSignal(signal)
    .maybeSingle<{ version: number }>();

  // Older databases still use the active questions configured for the asset type.
  if (
    templateError &&
    templateError.code !== 'PGRST205' &&
    templateError.code !== '42P01'
  ) {
    throw templateError;
  }
  if (template) return { kind: 'property', version: template.version } as const;

  const { data: questions, error: questionsError } = await supabase
    .from('preguntas_equipamento')
    .select('id')
    .eq('equipamento_id', equipamentoId)
    .eq('activa', true)
    .limit(1)
    .abortSignal(signal);

  if (questionsError) throw questionsError;
  return questions.length > 0
    ? ({ kind: 'general' } as const)
    : ({ kind: 'missing' } as const);
}

/** Una nueva programación nunca puede reemplazar la de otra sesión. */
export async function saveAdminChecklistSchedule(
  supabase: SupabaseClient,
  input: AdminChecklistScheduleUpsertInput & {
    expected: Pick<
      ChecklistScheduleQueryRow,
      'id' | 'property_id' | 'equipamento_id' | 'updated_at'
    > | null;
  },
): Promise<void> {
  const { expected } = input;
  const changes = {
    frequency: input.frequency,
    occurrences_per_day: input.occurrencesPerDay,
    execution_range_days: input.executionRangeDays ?? 1,
    window_start: input.windowStart,
    window_end: input.windowEnd,
    timezone: input.timezone ?? 'America/Lima',
    start_date: input.startDate ?? null,
    end_date: input.endDate ?? null,
    is_active: input.isActive,
    work_days: input.workDays ?? null,
    updated_by: input.userId,
  };

  if (expected === null) {
    const { error } = await supabase.from('checklist_schedules').insert({
      ...changes,
      property_id: input.propertyId,
      equipamento_id: input.equipamentoId,
      created_by: input.userId,
    });
    if (error?.code === '23505') {
      throw new Error(
        'Ya existe una programación para este tipo de activo. Actualiza la página para verla.',
      );
    }
    if (error) throw error;
    return;
  }

  const conflict =
    'La programación cambió o se eliminó. Actualiza la página antes de editarla.';
  if (
    !expected.id ||
    !expected.updated_at ||
    expected.property_id !== input.propertyId ||
    expected.equipamento_id !== input.equipamentoId
  ) {
    throw new Error(conflict);
  }

  // El trigger renueva updated_at en cada edición. Se compara sin redondear
  // los microsegundos de PostgreSQL ni volver a consultar antes de escribir.
  const { data, error } = await supabase
    .from('checklist_schedules')
    .update(changes)
    .eq('id', expected.id)
    .eq('property_id', input.propertyId)
    .eq('equipamento_id', input.equipamentoId)
    .eq('updated_at', expected.updated_at)
    .select('id')
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error(conflict);
}

export async function listAdminChecklistScheduleEquipments(
  supabase: SupabaseClient,
  input: {
    propertyId: string;
    equipamentoId: string;
  },
): Promise<AdminChecklistScheduleEquipmentItem[]> {
  return collectPages((from, to) =>
    supabase
      .from('equipos')
      .select('id, codigo, ubicacion, detalle_ubicacion')
      .eq('id_property', input.propertyId)
      .eq('id_equipamento', input.equipamentoId)
      .or('estatus.is.null,estatus.neq.INACTIVO')
      .order('codigo')
      .order('id')
      .range(from, to),
  );
}

export async function getAdminChecklistScheduleProgress(
  supabase: SupabaseClient,
  input: {
    propertyId: string;
    equipamentoId: string;
    frequency: AdminChecklistScheduleFrequency;
    startDate: string | null;
    endDate: string | null;
    executionRangeDays: number;
    occurrencesPerDay: number;
  },
  signal: AbortSignal,
): Promise<AdminChecklistScheduleProgress> {
  const { periodStart, periodEnd } = getSchedulePeriodForToday(input);

  if (input.endDate && periodStart > input.endDate) {
    return {
      total: 0,
      requiredOccurrences: 0,
      completedOccurrences: 0,
      periodStart,
      periodEnd,
      completed: [],
      pending: [],
    };
  }

  const { data: equipmentData, error: equipmentError } = await supabase
    .from('equipos')
    .select('id, codigo, ubicacion, detalle_ubicacion')
    .eq('id_property', input.propertyId)
    .eq('id_equipamento', input.equipamentoId)
    .order('codigo', { ascending: true })
    .abortSignal(signal);

  if (equipmentError) throw equipmentError;

  const equipmentRows = (equipmentData ??
    []) as ChecklistScheduleProgressEquipmentRow[];
  const equipmentIds = equipmentRows.map(item => item.id);

  if (equipmentIds.length === 0) {
    return {
      total: 0,
      requiredOccurrences: 0,
      completedOccurrences: 0,
      periodStart,
      periodEnd,
      completed: [],
      pending: [],
    };
  }

  const rangeStartUtc = new Date(`${periodStart}T00:00:00-05:00`);
  const rangeEndUtc = new Date(`${periodEnd}T00:00:00-05:00`);
  rangeEndUtc.setDate(rangeEndUtc.getDate() + 1);

  const { data: responseData, error: responseError } = await supabase
    .from('checklist_response')
    .select('equipo_id, submitted_at')
    .in('equipo_id', equipmentIds)
    .gte('submitted_at', rangeStartUtc.toISOString())
    .lt('submitted_at', rangeEndUtc.toISOString())
    .order('submitted_at', { ascending: false })
    .abortSignal(signal);

  if (responseError) throw responseError;

  const responsesByEquipo = new Map<string, string[]>();
  ((responseData ?? []) as ChecklistScheduleProgressResponseRow[]).forEach(
    item => {
      if (item.equipo_id && item.submitted_at) {
        const submissions = responsesByEquipo.get(item.equipo_id) ?? [];
        submissions.push(item.submitted_at);
        responsesByEquipo.set(item.equipo_id, submissions);
      }
    },
  );

  const completed: AdminChecklistScheduleProgress['completed'] = [];
  const pending: AdminChecklistScheduleProgress['pending'] = [];

  for (const equipment of equipmentRows) {
    const submissions = responsesByEquipo.get(equipment.id) ?? [];
    const completedOccurrences = Math.min(
      submissions.length,
      input.occurrencesPerDay,
    );
    const item = {
      equipoId: equipment.id,
      codigo: equipment.codigo,
      ubicacion: equipment.ubicacion,
      detalle_ubicacion: equipment.detalle_ubicacion,
      submitted_at: submissions[0] ?? null,
      completedOccurrences,
      requiredOccurrences: input.occurrencesPerDay,
    };

    if (completedOccurrences >= input.occurrencesPerDay) {
      completed.push(item);
    } else {
      pending.push(item);
    }
  }

  return {
    total: equipmentRows.length,
    requiredOccurrences: equipmentRows.length * input.occurrencesPerDay,
    completedOccurrences:
      completed.reduce((sum, item) => sum + item.completedOccurrences, 0) +
      pending.reduce((sum, item) => sum + item.completedOccurrences, 0),
    periodStart,
    periodEnd,
    completed,
    pending,
  };
}

export async function getAdminChecklistResponseById(
  supabase: SupabaseClient,
  responseId: string,
  includeLocation = false,
): Promise<AdminChecklistResponseRow | null> {
  const { data, error } = await supabase
    .from('checklist_response')
    .select(
      `
        id,
        client_submission_id,
        user_created,
        submitted_at,
        created_at,
        form_started_at,
        first_interaction_at,
        duration_seconds,
        interaction_count,
        equipo_id,
        building_name,
        equipamento_nombre,
        equipo_codigo,
        frequency,
        period_start,
        total_questions,
        total_ok,
        total_observed,
        total_photos,
        evidencia_general_fotos,
        respuestas_json
      `,
    )
    .eq('id', responseId)
    .maybeSingle();

  if (error) throw error;
  if (!data) return null;

  const response = mapChecklistResponse(data as ChecklistResponseQueryRow);

  await Promise.all([
    hydrateAnswerWeights(supabase, [response]),
    attachAuthors(supabase, [response]),
    includeLocation && attachChecklistLocations(supabase, [response]),
  ]);
  return response;
}

function mapChecklistResponse(
  item: ChecklistResponseQueryRow,
): AdminChecklistResponseRow {
  return {
    id: item.id,
    client_submission_id: item.client_submission_id,
    user_created: item.user_created,
    user_created_name: item.user_created,
    submitted_at: item.submitted_at,
    received_at: item.created_at ?? null,
    form_started_at: item.form_started_at,
    first_interaction_at: item.first_interaction_at,
    duration_seconds: item.duration_seconds,
    interaction_count: item.interaction_count,
    equipo_id: item.equipo_id,
    building_name: item.building_name,
    equipamento_nombre: item.equipamento_nombre,
    equipo_codigo: item.equipo_codigo,
    frequency: item.frequency,
    period_start: item.period_start,
    total_questions: item.total_questions,
    total_ok: item.total_ok,
    total_observed: item.total_observed,
    total_photos: item.total_photos,
    generalPhotos: item.evidencia_general_fotos ?? [],
    answers: item.respuestas_json?.respuestas ?? [],
    verification: item.respuestas_json?.verification
      ? { ...item.respuestas_json.verification, location: null }
      : undefined,
    estado_operatividad:
      item.respuestas_json?.resumen?.estado_operatividad ?? null,
    stand_by_verificado:
      item.respuestas_json?.resumen?.stand_by_verificado === true,
  };
}

async function attachAuthors(
  supabase: SupabaseClient,
  items: AdminChecklistResponseRow[],
) {
  const ids = [
    ...new Set(
      items.flatMap(row => (row.user_created ? [row.user_created] : [])),
    ),
  ];
  if (!ids.length) return;
  const { data } = await supabase
    .from('users')
    .select('id, first_name, last_name')
    .in('id', ids);
  const names = new Map(
    (data ?? []).map(person => [
      person.id,
      [person.first_name, person.last_name].filter(Boolean).join(' ').trim(),
    ]),
  );
  for (const row of items) {
    const name = row.user_created && names.get(row.user_created);
    if (name) row.user_created_name = name;
  }
}

async function attachChecklistLocations(
  supabase: SupabaseClient,
  responses: AdminChecklistResponseRow[],
) {
  const ids = responses.flatMap(row =>
    row.client_submission_id ? [row.client_submission_id] : [],
  );
  const locations = await getChecklistResponseLocations(supabase, ids);
  for (const row of responses) {
    if (row.verification && row.client_submission_id) {
      row.verification.location =
        locations.get(row.client_submission_id) ?? null;
    }
  }
}

async function hydrateAnswerWeights(
  supabase: SupabaseClient,
  responses: AdminChecklistResponseRow[],
): Promise<void> {
  const questionIds = Array.from(
    new Set(
      responses.flatMap(response =>
        response.answers
          .filter(answer => answer.ponderado === undefined)
          .map(answer => answer.pregunta_id),
      ),
    ),
  );

  if (questionIds.length === 0) return;

  const { data, error } = await supabase
    .from('preguntas_equipamento')
    .select('id, ponderado')
    .in('id', questionIds);

  if (error) throw error;

  const weights = new Map(
    ((data ?? []) as { id: string; ponderado: number | string | null }[]).map(
      item => [item.id, item.ponderado],
    ),
  );

  responses.forEach(response => {
    response.answers = response.answers.map(answer => ({
      ...answer,
      ponderado: answer.ponderado ?? weights.get(answer.pregunta_id) ?? null,
    }));
  });
}

export async function listAdminChecklistResponseFilterOptions(
  supabase: SupabaseClient,
  filters: Pick<
    AdminChecklistResponseFilters,
    'equipamentoId' | 'equipmentTypeIds'
  >,
): Promise<AdminChecklistResponseFilterOptions> {
  if (filters.equipmentTypeIds?.length === 0) return { buildings: [] };

  // Advance by name so repeated responses cannot crowd later properties out of the filter.
  const names = new Set<string>();
  let cursor: string | undefined;
  while (true) {
    let query = supabase
      .from('checklist_response')
      .select('building_name')
      .not('building_name', 'is', null)
      .order('building_name')
      .limit(1000);
    if (cursor !== undefined) query = query.gt('building_name', cursor);
    if (filters.equipamentoId)
      query = query.eq('equipamento_id', filters.equipamentoId);
    if (filters.equipmentTypeIds)
      query = query.in('equipamento_id', filters.equipmentTypeIds);
    const { data, error } = await query;
    if (error) throw error;
    for (const item of data ?? [])
      if (item.building_name) names.add(item.building_name);
    if (!data || data.length < 1000) break;
    cursor = data[data.length - 1].building_name;
  }
  return { buildings: Array.from(names, value => ({ value, label: value })) };
}

export async function updateAdminChecklistQuestion(
  supabase: SupabaseClient,
  input: AdminChecklistQuestionUpdateInput,
): Promise<void> {
  const parsedWeight =
    typeof input.ponderado === 'string' && input.ponderado.trim() === ''
      ? null
      : typeof input.ponderado === 'string'
        ? Number(input.ponderado)
        : input.ponderado;

  if (
    input.activa &&
    (typeof parsedWeight !== 'number' ||
      !Number.isFinite(parsedWeight) ||
      parsedWeight <= 0)
  ) {
    throw new Error('El peso de cada pregunta activa debe ser mayor al 0 %.');
  }

  const questionText = input.pregunta.trim();
  if (!questionText) throw new Error('Escribe la pregunta del checklist.');
  if (!Number.isInteger(input.orden) || input.orden < 1) {
    throw new Error('El orden de la pregunta debe ser un número mayor a cero.');
  }

  const { error } = await supabase
    .from('preguntas_equipamento')
    .update({
      activa: input.activa,
      ponderado: parsedWeight,
      pregunta: questionText,
      orden: input.orden,
      updated_at: new Date().toISOString(),
    })
    .eq('id', input.id);

  if (error) throw error;
}

export async function createAdminChecklistQuestion(
  supabase: SupabaseClient,
  input: AdminChecklistQuestionCreateInput,
): Promise<void> {
  const questionText = input.pregunta.trim();
  if (!questionText) throw new Error('Escribe la pregunta del checklist.');
  if (!Number.isInteger(input.orden) || input.orden < 1) {
    throw new Error('El orden de la pregunta debe ser un número mayor a cero.');
  }
  if (!Number.isFinite(input.ponderado) || input.ponderado <= 0) {
    throw new Error('El ponderado debe ser mayor a cero.');
  }

  const { error } = await supabase.from('preguntas_equipamento').insert({
    equipamento_id: input.equipamentoId,
    pregunta: questionText,
    orden: input.orden,
    activa: input.activa,
    ponderado: input.ponderado,
  });

  if (error) throw error;
}

export async function getAdminChecklistWorkdayCalendar(
  supabase: SupabaseClient,
): Promise<{
  config: AdminChecklistWorkdayConfigRow;
  exceptions: AdminChecklistWorkdayExceptionRow[];
}> {
  const [configResult, exceptions, siteDays] = await Promise.all([
    supabase
      .from('checklist_workday_config')
      .select('id, work_days, updated_at')
      .eq('id', GLOBAL_WORKDAY_CONFIG_ID)
      .maybeSingle(),
    collectPages((from, to) =>
      supabase
        .from('checklist_workday_exceptions')
        .select(
          'id, exception_date, description, is_working_day, updated_at, kind',
        )
        .order('exception_date')
        .range(from, to),
    ),
    collectPages((from, to) =>
      supabase
        .from('checklist_property_days')
        .select(
          'property_id,exception_date,description,is_working_day,kind,updated_at',
        )
        .order('exception_date')
        .order('property_id')
        .range(from, to),
    ),
  ]);
  if (configResult.error) throw configResult.error;
  const overrides = siteDays.map(e => ({
    ...e,
    id: e.property_id + ':' + e.exception_date,
  }));
  const configData = configResult.data as {
    id: string;
    work_days: number[] | null;
    updated_at: string | null;
  } | null;

  return {
    config: {
      id: configData?.id ?? GLOBAL_WORKDAY_CONFIG_ID,
      work_days: configData?.work_days?.length
        ? configData.work_days
        : [1, 2, 3, 4, 5],
      updated_at: configData?.updated_at ?? null,
    },
    exceptions: [...overrides, ...exceptions],
  };
}

export async function upsertAdminChecklistWorkdayConfig(
  supabase: SupabaseClient,
  workDays: number[],
): Promise<void> {
  const { error } = await supabase.from('checklist_workday_config').upsert(
    {
      id: GLOBAL_WORKDAY_CONFIG_ID,
      work_days: workDays,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'id' },
  );

  if (error) throw error;
}

export async function saveCalendarDay(
  supabase: SupabaseClient,
  day: string,
  sites: string[] | null,
  kind: 'working' | 'off' | 'holiday' | 'inherit',
  description: string,
  dates: AdminChecklistWorkdayExceptionRow[],
) {
  const previous = Object.fromEntries(
    (sites ?? ['general']).map(id => [
      id,
      dates.find(
        e => e.exception_date === day && (e.property_id ?? 'general') === id,
      )?.updated_at ?? null,
    ]),
  );
  const { error } = await supabase.rpc('save_checklist_day', {
    p_day: day,
    p_sites: sites,
    p_kind: kind,
    p_description: description,
    p_previous: previous,
  });
  if (error)
    throw new Error(
      error.code === '40001'
        ? 'El calendario cambió. Actualiza la página antes de guardar.'
        : 'No se pudieron guardar los cambios. Revisa la selección.',
    );
}
