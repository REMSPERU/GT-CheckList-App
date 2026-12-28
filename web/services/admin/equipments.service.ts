import type { SupabaseClient } from '@supabase/supabase-js';

import { getEquipmentDetailType } from '@/lib/equipment-pump-types';
import type {
  AdminEquipmentDetailRow,
  AdminEquipmentExportRow,
  AdminEquipmentFilters,
  AdminEquipmentQrRow,
  AdminEquipmentRow,
  AdminEquipmentTypeRow,
  AdminPaginatedResult,
  AdminPropertyRow,
} from '@/types/admin';

import { type EquipmentQueryRow } from './admin-query-helpers';
import { listAdminEquipmentProperties } from './properties.service';
import { listAdminEquipmentTypes } from './equipment-types.service';

type EquipmentClassification = {
  equipment_detail: Record<string, unknown> | null;
  equipamentos: { abreviatura: string | null } | null;
};

type AdminEquipmentRawRow = EquipmentQueryRow & {
  equipment_detail?: unknown;
  created_at?: string | null;
  updated_at?: string | null;
  created?: string | null;
  updated?: string | null;
  created_by?: string | null;
  updated_by?: string | null;
  [key: string]: unknown;
};

type AdminPropertyDetailRow = {
  image_url?: string | null;
  id?: string | null;
  name?: string | null;
  code?: string | null;
  address?: string | null;
  city?: string | null;
  is_active?: boolean | null;
  maintenance_priority?: string | null;
};

const EMPTY_UUID = '00000000-0000-0000-0000-000000000000';

const DETAIL_FILTER_KEYS = [
  'marca',
  'modelo',
  'serie',
  'capacidad',
  'potencia',
  'rpm',
  'presion',
  'refrigerante',
  'tiene_vdf',
  'fases',
  'voltaje',
  'tipo_tablero',
  'anio_operacion',
] as const;

const OPERATION_YEAR_KEYS = [
  'anio_operacion',
  'ano_operacion',
  'anio_operacion_motor',
  'ano_operacion_motor',
  'motor_ano',
  'bomba_ano',
  'ano_tablero',
] as const;

async function getEquipmentPropertyIds(supabase: SupabaseClient) {
  const properties = await listAdminEquipmentProperties(supabase);
  return {
    properties,
    ids: properties.map(property => property.id),
  };
}

export const ADDITIONAL_DETAIL_FILTERS = [
  { key: 'numero_unidad', label: 'Número de unidad' },
  { key: 'capacidad_bomba', label: 'Capacidad de bomba' },
  { key: 'capacidad_motor', label: 'Capacidad de motor' },
  { key: 'capacidad_enfriamiento', label: 'Capacidad de enfriamiento' },
  { key: 'capacidad_flujo', label: 'Capacidad de flujo' },
  { key: 'tipo_refrigerante', label: 'Tipo de refrigerante' },
  { key: 'tipo_compresor', label: 'Tipo de compresor' },
  { key: 'tipo_sistema', label: 'Tipo de sistema' },
  { key: 'estado_sistema', label: 'Estado del sistema' },
  { key: 'tipo_transferencia', label: 'Tipo de transferencia' },
  { key: 'tipo_llamada', label: 'Tipo de llamada' },
  { key: 'tipo_vidrio', label: 'Tipo de vidrio' },
  { key: 'sistema_operacion', label: 'Sistema operativo' },
  { key: 'software_marca', label: 'Marca de software' },
  { key: 'tiene_servidor', label: 'Tiene servidor' },
  { key: 'vdf.tiene_vdf', label: 'VDF integrado' },
] as const;

function getDetailValue(detail: Record<string, unknown>, key: string): unknown {
  return key.split('.').reduce<unknown>((value, segment) => {
    if (!value || typeof value !== 'object' || Array.isArray(value))
      return null;
    return (value as Record<string, unknown>)[segment];
  }, detail);
}

function getDetailJsonPath(key: string): string {
  const segments = key.split('.');
  return segments
    .map((segment, index) =>
      index === segments.length - 1 ? `->>${segment}` : `->${segment}`,
    )
    .reduce((path, segment) => `${path}${segment}`, 'equipment_detail');
}

async function getEquipmentTypeIdsBySystem(
  supabase: SupabaseClient,
  systemId: string,
) {
  const { data, error } = await supabase
    .from('equipamentos')
    .select('id')
    .eq('id_sistema', systemId);

  if (error) throw error;

  return (data ?? []).map(item => item.id as string);
}

/** Gets selectable technical-detail values for the current inventory scope. */
export async function getEquipmentDetailFilterOptions(
  supabase: SupabaseClient,
  filters?: {
    propertyIds?: string[];
    systemId?: string;
    equipmentTypeId?: string;
  },
): Promise<Record<string, string[]>> {
  const values = new Map<string, Set<string>>(
    DETAIL_FILTER_KEYS.map(key => [key, new Set<string>()]),
  );
  const propertyScope = await getEquipmentPropertyIds(supabase);
  let matchedIds: string[] | null = null;
  if (filters?.systemId) {
    matchedIds = await getEquipmentTypeIdsBySystem(supabase, filters.systemId);
  }

  let pageNum = 0;
  const pageSize = 1000;
  let hasMore = true;

  while (hasMore) {
    let query = supabase
      .from('equipos')
      .select('equipment_detail')
      .not('equipment_detail', 'is', null)
      .range(pageNum * pageSize, pageNum * pageSize + pageSize - 1);
    query = query.in(
      'id_property',
      propertyScope.ids.length ? propertyScope.ids : [EMPTY_UUID],
    );

    if (filters?.propertyIds?.length) {
      query = query.in('id_property', filters.propertyIds);
    }
    if (matchedIds) {
      query = query.in(
        'id_equipamento',
        matchedIds.length > 0 ? matchedIds : [EMPTY_UUID],
      );
    }
    if (filters?.equipmentTypeId) {
      query = query.eq('id_equipamento', filters.equipmentTypeId);
    }

    const { data, error } = await query;
    if (error) throw error;

    for (const row of data ?? []) {
      const detail = row.equipment_detail;
      if (!detail || typeof detail !== 'object' || Array.isArray(detail))
        continue;

      const record = detail as Record<string, unknown>;
      const technical =
        record.detalle_tecnico &&
        typeof record.detalle_tecnico === 'object' &&
        !Array.isArray(record.detalle_tecnico)
          ? (record.detalle_tecnico as Record<string, unknown>)
          : null;

      for (const key of DETAIL_FILTER_KEYS) {
        const value =
          key === 'anio_operacion'
            ? OPERATION_YEAR_KEYS.map(yearKey => record[yearKey]).find(
                year => year !== null && year !== undefined && year !== '',
              )
            : (technical?.[key] ?? record[key]);
        if (typeof value === 'string' && value.trim()) {
          values.get(key)?.add(value.trim());
        } else if (typeof value === 'number' || typeof value === 'boolean') {
          values.get(key)?.add(String(value));
        }
      }

      for (const filter of ADDITIONAL_DETAIL_FILTERS) {
        const value = getDetailValue(record, filter.key);
        if (typeof value === 'string' && value.trim()) {
          values.set(filter.key, values.get(filter.key) ?? new Set<string>());
          values.get(filter.key)?.add(value.trim());
        } else if (typeof value === 'number' || typeof value === 'boolean') {
          values.set(filter.key, values.get(filter.key) ?? new Set<string>());
          values.get(filter.key)?.add(String(value));
        }
      }
    }

    if (!data || data.length < pageSize) {
      hasMore = false;
    } else {
      pageNum++;
    }
  }

  return Object.fromEntries(
    Array.from(values, ([key, options]) => [
      key,
      Array.from(options).sort((a, b) => a.localeCompare(b)),
    ]),
  );
}

export async function getDistinctEquipmentDetailTypes(
  supabase: SupabaseClient,
  filters?: {
    propertyId?: string;
    propertyIds?: string[];
    systemId?: string;
    equipmentTypeId?: string;
  },
): Promise<string[]> {
  const types = new Set<string>();
  let pageNum = 0;
  const pageSize = 1000;
  let hasMore = true;

  // Pre-resolve system types once if systemId is provided
  const propertyScope = await getEquipmentPropertyIds(supabase);
  let matchedIds: string[] | null = null;
  if (filters?.systemId) {
    matchedIds = await getEquipmentTypeIdsBySystem(supabase, filters.systemId);
  }

  while (hasMore) {
    const fromIdx = pageNum * pageSize;
    const toIdx = fromIdx + pageSize - 1;

    let query = supabase
      .from('equipos')
      .select('equipment_detail,equipamentos(abreviatura)')
      .not('equipment_detail', 'is', null)
      .order('id')
      .range(fromIdx, toIdx);
    query = query.in(
      'id_property',
      propertyScope.ids.length ? propertyScope.ids : [EMPTY_UUID],
    );

    if (filters?.propertyIds?.length) {
      query = query.in('id_property', filters.propertyIds);
    } else if (filters?.propertyId) {
      query = query.eq('id_property', filters.propertyId);
    }

    if (filters?.systemId && matchedIds) {
      query = query.in(
        'id_equipamento',
        matchedIds.length > 0 ? matchedIds : [EMPTY_UUID],
      );
    }

    if (filters?.equipmentTypeId) {
      query = query.eq('id_equipamento', filters.equipmentTypeId);
    }

    const { data, error } = await query.returns<EquipmentClassification[]>();
    if (error) throw error;

    if (data && data.length > 0) {
      data.forEach(item => {
        const detail = item?.equipment_detail;
        if (detail && typeof detail === 'object') {
          const rawTipo = getEquipmentDetailType(
            detail,
            item.equipamentos?.abreviatura,
          );
          if (typeof rawTipo === 'string') {
            const trimmed = rawTipo.trim();
            if (trimmed) {
              types.add(trimmed);
            }
          }
        }
      });
      if (data.length < pageSize) {
        hasMore = false;
      } else {
        pageNum++;
      }
    } else {
      hasMore = false;
    }
  }

  return Array.from(types).sort((a, b) => a.localeCompare(b));
}

export async function getDistinctEquipmentDetailSubtypes(
  supabase: SupabaseClient,
  filters?: {
    propertyId?: string;
    propertyIds?: string[];
    systemId?: string;
    equipmentTypeId?: string;
    tipo?: string;
  },
): Promise<string[]> {
  const subtypes = new Set<string>();
  let pageNum = 0;
  const pageSize = 1000;
  let hasMore = true;

  let matchedIds: string[] | null = null;
  if (filters?.systemId) {
    matchedIds = await getEquipmentTypeIdsBySystem(supabase, filters.systemId);
  }

  while (hasMore) {
    const fromIdx = pageNum * pageSize;
    const toIdx = fromIdx + pageSize - 1;

    let query = supabase
      .from('equipos')
      .select('equipment_detail,equipamentos(abreviatura)')
      .not('equipment_detail', 'is', null)
      .order('id')
      .range(fromIdx, toIdx);

    if (filters?.propertyIds?.length) {
      query = query.in('id_property', filters.propertyIds);
    } else if (filters?.propertyId) {
      query = query.eq('id_property', filters.propertyId);
    }

    if (filters?.systemId && matchedIds) {
      query = query.in(
        'id_equipamento',
        matchedIds.length > 0 ? matchedIds : [EMPTY_UUID],
      );
    }

    if (filters?.equipmentTypeId) {
      query = query.eq('id_equipamento', filters.equipmentTypeId);
    }

    const { data, error } = await query.returns<EquipmentClassification[]>();
    if (error) throw error;

    if (data && data.length > 0) {
      data.forEach(item => {
        const detail = item?.equipment_detail;
        if (detail && typeof detail === 'object') {
          const rawTipo = getEquipmentDetailType(
            detail,
            item.equipamentos?.abreviatura,
          );
          if (filters?.tipo && rawTipo !== filters.tipo) {
            return;
          }
          const rawSubtipo =
            detail.subtipo ||
            detail.sub_tipo ||
            (detail.tipo && detail.tipo !== detail.tipo_bomba
              ? detail.tipo_bomba
              : detail.tipo_bomba && detail.tipo_bomba !== detail.tipo
                ? detail.tipo_bomba
                : undefined);
          if (typeof rawSubtipo === 'string') {
            const trimmed = rawSubtipo.trim();
            if (trimmed) {
              subtypes.add(trimmed);
            }
          }
        }
      });
      if (data.length < pageSize) {
        hasMore = false;
      } else {
        pageNum++;
      }
    } else {
      hasMore = false;
    }
  }

  return Array.from(subtypes).sort((a, b) => a.localeCompare(b));
}

export async function listAdminEquipments(
  supabase: SupabaseClient,
  filters: AdminEquipmentFilters,
): Promise<AdminPaginatedResult<AdminEquipmentRow>> {
  const from = (filters.page - 1) * filters.pageSize;
  const to = from + filters.pageSize - 1;
  const search = filters.search?.trim();
  const propertyScope = await getEquipmentPropertyIds(supabase);

  let query = supabase
    .from('equipos')
    .select(
      `
        id,
        id_property,
        id_equipamento,
        codigo,
        ubicacion,
        detalle_ubicacion,
        estatus,
        config
      `,
      { count: 'exact' },
    )
    .order('codigo', { ascending: true });

  query = query.in(
    'id_property',
    propertyScope.ids.length > 0 ? propertyScope.ids : [EMPTY_UUID],
  );

  if (filters.status && filters.status !== 'TODOS') {
    query = query.eq('estatus', filters.status);
  }

  if (filters.propertyIds?.length) {
    query = query.in('id_property', filters.propertyIds);
  } else if (filters.propertyId) {
    query = query.eq('id_property', filters.propertyId);
  }

  if (filters.systemId) {
    const matchedIds = await getEquipmentTypeIdsBySystem(
      supabase,
      filters.systemId,
    );
    query = query.in(
      'id_equipamento',
      matchedIds.length > 0 ? matchedIds : [EMPTY_UUID],
    );
  }

  if (filters.equipmentTypeId) {
    query = query.eq('id_equipamento', filters.equipmentTypeId);
  }

  if (filters.config && filters.config !== 'TODOS') {
    query = query.eq('config', filters.config === 'SI');
  }

  if (filters.city) {
    const matchedPropIds = propertyScope.properties
      .filter(p => p.city === filters.city)
      .map(p => p.id);
    query = query.in(
      'id_property',
      matchedPropIds.length > 0 ? matchedPropIds : [EMPTY_UUID],
    );
  }

  if (filters.frecuencia) {
    const allTypes = await listAdminEquipmentTypes(supabase);
    const matchedTypeIds = allTypes
      .filter(t => t.frecuencia === filters.frecuencia)
      .map(t => t.id);
    query = query.in(
      'id_equipamento',
      matchedTypeIds.length > 0 ? matchedTypeIds : [EMPTY_UUID],
    );
  }

  if (filters.fases) {
    const allTypes = await listAdminEquipmentTypes(supabase);
    const selectedType = allTypes.find(t => t.id === filters.equipmentTypeId);
    const isElectricalPanel = selectedType?.abreviatura === 'TBELEC';
    if (isElectricalPanel) {
      query = query.eq(
        'equipment_detail->detalle_tecnico->>fases',
        filters.fases,
      );
    } else {
      query = query.eq('equipment_detail->>fases', filters.fases);
    }
  }

  if (filters.voltaje) {
    const allTypes = await listAdminEquipmentTypes(supabase);
    const selectedType = allTypes.find(t => t.id === filters.equipmentTypeId);
    const isElectricalPanel = selectedType?.abreviatura === 'TBELEC';
    if (isElectricalPanel) {
      query = query.eq(
        'equipment_detail->detalle_tecnico->>voltaje',
        filters.voltaje,
      );
    } else {
      query = query.ilike(
        'equipment_detail->>voltaje',
        `%${filters.voltaje.trim()}%`,
      );
    }
  }

  if (filters.tipoTablero) {
    query = query.eq(
      'equipment_detail->detalle_tecnico->>tipo_tablero',
      filters.tipoTablero,
    );
  }

  if (filters.marca) {
    query = query.ilike(
      'equipment_detail->>marca',
      `%${filters.marca.trim()}%`,
    );
  }

  if (filters.modelo) {
    query = query.ilike(
      'equipment_detail->>modelo',
      `%${filters.modelo.trim()}%`,
    );
  }

  if (filters.serie) {
    query = query.ilike(
      'equipment_detail->>serie',
      `%${filters.serie.trim()}%`,
    );
  }

  if (filters.capacidad) {
    query = query.ilike(
      'equipment_detail->>capacidad',
      `%${filters.capacidad.trim()}%`,
    );
  }

  if (filters.potencia) {
    query = query.ilike(
      'equipment_detail->>potencia',
      `%${filters.potencia.trim()}%`,
    );
  }

  if (filters.rpm) {
    query = query.ilike('equipment_detail->>rpm', `%${filters.rpm.trim()}%`);
  }

  if (filters.presion) {
    query = query.ilike(
      'equipment_detail->>presion',
      `%${filters.presion.trim()}%`,
    );
  }

  if (filters.refrigerante) {
    query = query.eq('equipment_detail->>refrigerante', filters.refrigerante);
  }

  if (filters.tipo) {
    query = query.or(
      `equipment_detail->>tipo.eq.${filters.tipo},equipment_detail->>tipo_bomba.eq.${filters.tipo}`,
    );
  }

  if (filters.subtipo) {
    query = query.or(
      `equipment_detail->>subtipo.eq.${filters.subtipo},equipment_detail->>sub_tipo.eq.${filters.subtipo},equipment_detail->>tipo_bomba.eq.${filters.subtipo}`,
    );
  }

  if (filters.tieneVdf && filters.tieneVdf !== 'TODOS') {
    query = query.eq(
      'equipment_detail->>tiene_vdf',
      filters.tieneVdf === 'SI' ? 'true' : 'false',
    );
  }

  if (filters.anioOperacion) {
    query = query.or(
      OPERATION_YEAR_KEYS.map(
        key => `equipment_detail->>${key}.eq.${filters.anioOperacion}`,
      ).join(','),
    );
  }

  for (const filter of ADDITIONAL_DETAIL_FILTERS) {
    const value = filters.detailFilters?.[filter.key];
    if (value) query = query.eq(getDetailJsonPath(filter.key), value);
  }

  if (search) {
    query = query.or(
      `ubicacion.ilike.%${search}%,detalle_ubicacion.ilike.%${search}%`,
    );
  }

  const { data, error, count } = await query.range(from, to);
  if (error) throw error;

  const rows = (data ?? []) as EquipmentQueryRow[];
  const [equipmentTypes] = await Promise.all([
    listAdminEquipmentTypes(supabase),
  ]);
  const propertiesById = new Map(
    propertyScope.properties.map(property => [property.id, property]),
  );
  const equipmentTypesById = new Map(
    equipmentTypes.map(item => [item.id, item]),
  );

  return {
    items: rows.map(item => {
      const property = item.id_property
        ? propertiesById.get(item.id_property)
        : null;
      const equipmentType = item.id_equipamento
        ? equipmentTypesById.get(item.id_equipamento)
        : null;

      return {
        id: item.id,
        codigo: item.codigo,
        ubicacion: item.ubicacion,
        detalle_ubicacion: item.detalle_ubicacion,
        estatus: item.estatus,
        config: item.config,
        propertyName: property?.name ?? 'Sin inmueble',
        propertyCode: property?.code ?? null,
        propertyCity: property?.city ?? null,
        equipmentName: equipmentType?.nombre ?? 'Sin tipo',
        equipmentAbbreviation: equipmentType?.abreviatura ?? null,
      };
    }),
    total: count ?? 0,
  };
}

type QrEquipmentDetailRow = {
  id_equipamento: string | null;
  tipo: unknown;
  tipo_bomba: unknown;
  subtipo: unknown;
  sub_tipo: unknown;
};

/** Loads both detail filters for one property without returning the full JSON. */
export async function listQrEquipmentDetailOptions(
  supabase: SupabaseClient,
  filters: { propertyId: string; systemId: string; equipmentTypeId: string },
  equipmentTypes: AdminEquipmentTypeRow[],
  signal: AbortSignal,
): Promise<Map<string, string[]>> {
  const options = new Map<string, Set<string>>();
  if (!filters.propertyId) return new Map();

  const systemTypeIds = filters.systemId
    ? equipmentTypes
        .filter(type => type.systemId === filters.systemId)
        .map(type => type.id)
    : null;
  if (systemTypeIds?.length === 0) return new Map();
  const abbreviations = new Map(
    equipmentTypes.map(type => [type.id, type.abreviatura]),
  );

  const pageSize = 1000;
  for (let offset = 0; ; offset += pageSize) {
    let query = supabase
      .from('equipos')
      .select(
        'id_equipamento,tipo:equipment_detail->tipo,tipo_bomba:equipment_detail->tipo_bomba,subtipo:equipment_detail->subtipo,sub_tipo:equipment_detail->sub_tipo',
      )
      .eq('id_property', filters.propertyId)
      .not('equipment_detail', 'is', null)
      .order('id')
      .range(offset, offset + pageSize - 1)
      .abortSignal(signal);

    if (systemTypeIds) query = query.in('id_equipamento', systemTypeIds);
    if (filters.equipmentTypeId) {
      query = query.eq('id_equipamento', filters.equipmentTypeId);
    }

    const { data, error } = await query;
    if (error) throw error;

    const rows = (data ?? []) as QrEquipmentDetailRow[];
    for (const row of rows) {
      const tipo = getEquipmentDetailType(
        row,
        row.id_equipamento ? abbreviations.get(row.id_equipamento) : null,
      );
      if (!tipo) continue;

      const subtypes = options.get(tipo) ?? new Set<string>();
      options.set(tipo, subtypes);
      const rawSubtipo =
        row.subtipo ||
        row.sub_tipo ||
        (row.tipo !== row.tipo_bomba ? row.tipo_bomba : undefined);
      if (typeof rawSubtipo === 'string' && rawSubtipo.trim()) {
        subtypes.add(rawSubtipo.trim());
      }
    }

    if (rows.length < pageSize) break;
  }

  return new Map(
    [...options]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([tipo, subtypes]) => [
        tipo,
        [...subtypes].sort((a, b) => a.localeCompare(b)),
      ]),
  );
}

export async function listAdminEquipmentsForQr(
  supabase: SupabaseClient,
  filters: Omit<AdminEquipmentFilters, 'page' | 'pageSize'>,
  {
    properties,
    equipmentTypes,
  }: {
    properties: AdminPropertyRow[];
    equipmentTypes: AdminEquipmentTypeRow[];
  },
): Promise<AdminEquipmentQrRow[]> {
  const search = filters.search?.trim();
  const propertyIds = properties.map(property => property.id);
  const equipmentTypesById = new Map(
    equipmentTypes.map(item => [item.id, item]),
  );
  let query = supabase
    .from('equipos')
    .select('id, codigo, ubicacion, detalle_ubicacion, id_equipamento')
    .order('codigo', {
      ascending: true,
    });

  if (filters.status && filters.status !== 'TODOS') {
    query = query.eq('estatus', filters.status);
  }

  if (filters.propertyId && !filters.propertyIds?.length) {
    if (!propertyIds.includes(filters.propertyId)) return [];
    query = query.eq('id_property', filters.propertyId);
  } else {
    const requestedIds = filters.propertyIds;
    const scope = requestedIds?.length
      ? propertyIds.filter(id => requestedIds.includes(id))
      : propertyIds;
    if (!scope.length) return [];
    query = query.in('id_property', scope);
  }

  if (filters.systemId) {
    const matchedIds = equipmentTypes
      .filter(type => type.systemId === filters.systemId)
      .map(type => type.id);
    query = query.in(
      'id_equipamento',
      matchedIds.length > 0 ? matchedIds : [EMPTY_UUID],
    );
  }

  if (filters.equipmentTypeId) {
    query = query.eq('id_equipamento', filters.equipmentTypeId);
  }

  if (filters.config && filters.config !== 'TODOS') {
    query = query.eq('config', filters.config === 'SI');
  }

  if (filters.city) {
    const matchedPropIds = properties
      .filter(p => p.city === filters.city)
      .map(p => p.id);
    query = query.in(
      'id_property',
      matchedPropIds.length > 0 ? matchedPropIds : [EMPTY_UUID],
    );
  }

  if (filters.frecuencia) {
    const matchedTypeIds = equipmentTypes
      .filter(t => t.frecuencia === filters.frecuencia)
      .map(t => t.id);
    query = query.in(
      'id_equipamento',
      matchedTypeIds.length > 0 ? matchedTypeIds : [EMPTY_UUID],
    );
  }

  if (filters.fases) {
    const selectedType = equipmentTypes.find(
      t => t.id === filters.equipmentTypeId,
    );
    const isElectricalPanel = selectedType?.abreviatura === 'TBELEC';
    if (isElectricalPanel) {
      query = query.eq(
        'equipment_detail->detalle_tecnico->>fases',
        filters.fases,
      );
    } else {
      query = query.eq('equipment_detail->>fases', filters.fases);
    }
  }

  if (filters.voltaje) {
    const selectedType = equipmentTypes.find(
      t => t.id === filters.equipmentTypeId,
    );
    const isElectricalPanel = selectedType?.abreviatura === 'TBELEC';
    if (isElectricalPanel) {
      query = query.eq(
        'equipment_detail->detalle_tecnico->>voltaje',
        filters.voltaje,
      );
    } else {
      query = query.ilike(
        'equipment_detail->>voltaje',
        `%${filters.voltaje.trim()}%`,
      );
    }
  }

  if (filters.tipoTablero) {
    query = query.eq(
      'equipment_detail->detalle_tecnico->>tipo_tablero',
      filters.tipoTablero,
    );
  }

  if (filters.marca) {
    query = query.ilike(
      'equipment_detail->>marca',
      `%${filters.marca.trim()}%`,
    );
  }

  if (filters.modelo) {
    query = query.ilike(
      'equipment_detail->>modelo',
      `%${filters.modelo.trim()}%`,
    );
  }

  if (filters.serie) {
    query = query.ilike(
      'equipment_detail->>serie',
      `%${filters.serie.trim()}%`,
    );
  }

  if (filters.capacidad) {
    query = query.ilike(
      'equipment_detail->>capacidad',
      `%${filters.capacidad.trim()}%`,
    );
  }

  if (filters.potencia) {
    query = query.ilike(
      'equipment_detail->>potencia',
      `%${filters.potencia.trim()}%`,
    );
  }

  if (filters.rpm) {
    query = query.ilike('equipment_detail->>rpm', `%${filters.rpm.trim()}%`);
  }

  if (filters.presion) {
    query = query.ilike(
      'equipment_detail->>presion',
      `%${filters.presion.trim()}%`,
    );
  }

  if (filters.refrigerante) {
    query = query.eq('equipment_detail->>refrigerante', filters.refrigerante);
  }

  if (filters.tipo) {
    query = query.or(
      `equipment_detail->>tipo.eq.${filters.tipo},equipment_detail->>tipo_bomba.eq.${filters.tipo}`,
    );
  }

  if (filters.subtipo) {
    query = query.or(
      `equipment_detail->>subtipo.eq.${filters.subtipo},equipment_detail->>sub_tipo.eq.${filters.subtipo},equipment_detail->>tipo_bomba.eq.${filters.subtipo}`,
    );
  }

  if (filters.tieneVdf && filters.tieneVdf !== 'TODOS') {
    query = query.eq(
      'equipment_detail->>tiene_vdf',
      filters.tieneVdf === 'SI' ? 'true' : 'false',
    );
  }

  if (search) {
    query = query.or(
      `ubicacion.ilike.%${search}%,detalle_ubicacion.ilike.%${search}%`,
    );
  }

  const allRows: AdminEquipmentQrRow[] = [];
  const batchSize = 1000;
  let from = 0;

  while (true) {
    const { data, error } = await query.range(from, from + batchSize - 1);
    if (error) throw error;

    const rawRows = (data ?? []) as {
      id: string;
      codigo: string | null;
      ubicacion: string | null;
      detalle_ubicacion: string | null;
      id_equipamento: string | null;
    }[];
    const rows = rawRows
      .filter(item => !!item.codigo)
      .map(item => ({
        id: item.id,
        codigo: item.codigo as string,
        equipmentName: item.id_equipamento
          ? (equipmentTypesById.get(item.id_equipamento)?.nombre ?? 'Sin tipo')
          : 'Sin tipo',
        ubicacion: item.ubicacion,
        detalle_ubicacion: item.detalle_ubicacion,
      }));
    allRows.push(...rows);

    if (rawRows.length < batchSize) {
      break;
    }

    from += batchSize;
  }

  return allRows;
}

export async function getAdminEquipmentById(
  supabase: SupabaseClient,
  equipmentId: string,
  signal?: AbortSignal,
): Promise<
  (AdminEquipmentDetailRow & { propertyImageUrl: string | null }) | null
> {
  const query = supabase
    .from('equipos')
    .select(
      `
      *,
      properties!inner(id,name,code,city,address,maintenance_priority,is_active,image_url),
      equipamentos(nombre,abreviatura,Frecuencia,sistemas(nombre))
    `,
    )
    .eq('id', equipmentId);
  if (signal) query.abortSignal(signal);
  const { data, error } = await query.maybeSingle<
    AdminEquipmentRawRow & {
      properties: AdminPropertyDetailRow;
      equipamentos: {
        nombre: string | null;
        abreviatura: string | null;
        Frecuencia: string | null;
        sistemas: { nombre: string | null } | null;
      } | null;
    }
  >();
  if (error) throw error;
  if (!data) return null;
  const { properties: property, equipamentos: equipmentType, ...row } = data;
  return {
    id: row.id,
    id_property: row.id_property,
    id_equipamento: row.id_equipamento,
    codigo: row.codigo,
    ubicacion: row.ubicacion,
    detalle_ubicacion: row.detalle_ubicacion,
    estatus: row.estatus,
    config: row.config,
    equipment_detail: row.equipment_detail ?? null,
    created_at: row.created_at ?? null,
    updated_at: row.updated_at ?? null,
    created: row.created ?? null,
    updated: row.updated ?? null,
    created_by: row.created_by ?? null,
    updated_by: row.updated_by ?? null,
    propertyImageUrl: property.image_url ?? null,
    propertyName: property?.name ?? 'Sin inmueble',
    propertyCode: property?.code ?? null,
    propertyCity: property?.city ?? null,
    propertyAddress: property?.address ?? null,
    propertyPriority: property?.maintenance_priority ?? null,
    propertyIsActive: property?.is_active ?? null,
    equipmentName: equipmentType?.nombre ?? 'Sin tipo',
    equipmentAbbreviation: equipmentType?.abreviatura ?? null,
    equipmentFrequency: equipmentType?.Frecuencia ?? null,
    systemName: equipmentType
      ? (equipmentType.sistemas?.nombre ?? 'Sin especialidad')
      : null,
    rawData: row,
  };
}

/** Guarda únicamente los campos editados si la ficha sigue en la misma versión. */
export async function updateAdminEquipment(
  supabase: SupabaseClient,
  original: AdminEquipmentDetailRow,
  next: AdminEquipmentDetailRow,
): Promise<AdminEquipmentDetailRow> {
  const updates: Partial<
    Pick<
      AdminEquipmentDetailRow,
      'codigo' | 'ubicacion' | 'detalle_ubicacion' | 'equipment_detail'
    >
  > = {};
  if (next.codigo !== original.codigo)
    updates.codigo = next.codigo?.trim().toUpperCase() || null;
  if (next.ubicacion !== original.ubicacion)
    updates.ubicacion = next.ubicacion || null;
  if (next.detalle_ubicacion !== original.detalle_ubicacion)
    updates.detalle_ubicacion = next.detalle_ubicacion?.trim() || null;
  if (
    JSON.stringify(next.equipment_detail) !==
    JSON.stringify(original.equipment_detail)
  )
    updates.equipment_detail = next.equipment_detail;
  if (!Object.keys(updates).length) return original;
  const query = supabase.from('equipos').update(updates).eq('id', original.id);
  const version = original.updated_at;
  const { data, error } = await (
    version ? query.eq('updated_at', version) : query.is('updated_at', null)
  )
    .select(
      'codigo,ubicacion,detalle_ubicacion,equipment_detail,updated_at,updated_by',
    )
    .maybeSingle();
  if (error) {
    if (error.code === '23505')
      throw Error('Ese código ya está registrado. Elige otro código.');
    if (error.code === '42501')
      throw Error('No tienes permiso para editar este activo.');
    if (error.code === '22001')
      throw Error('El código o la ubicación superan el tamaño permitido.');
    throw Error(
      'No se pudo guardar la ficha. Revisa los datos e inténtalo nuevamente.',
    );
  }
  if (!data)
    throw Error(
      'La ficha cambió o ya no tienes acceso. Recarga la página antes de volver a editar.',
    );
  return { ...original, ...data, rawData: { ...original.rawData, ...data } };
}

export async function listAdminEquipmentsForExport(
  supabase: SupabaseClient,
  filters: Omit<AdminEquipmentFilters, 'page' | 'pageSize'>,
): Promise<AdminEquipmentExportRow[]> {
  const search = filters.search?.trim();
  const [equipmentTypes, propertyScope] = await Promise.all([
    listAdminEquipmentTypes(supabase),
    getEquipmentPropertyIds(supabase),
  ]);
  const properties = propertyScope.properties;
  const equipmentTypesById = new Map(
    equipmentTypes.map(item => [item.id, item]),
  );
  const propertiesById = new Map(properties.map(item => [item.id, item]));

  let query = supabase
    .from('equipos')
    .select(
      'id, codigo, id_property, id_equipamento, ubicacion, detalle_ubicacion, estatus, config, equipment_detail',
    )
    .order('codigo', { ascending: true });

  query = query.in(
    'id_property',
    propertyScope.ids.length > 0 ? propertyScope.ids : [EMPTY_UUID],
  );

  if (filters.status && filters.status !== 'TODOS') {
    query = query.eq('estatus', filters.status);
  }

  if (filters.propertyIds?.length) {
    query = query.in('id_property', filters.propertyIds);
  } else if (filters.propertyId) {
    query = query.eq('id_property', filters.propertyId);
  }

  if (filters.systemId) {
    const matchedIds = await getEquipmentTypeIdsBySystem(
      supabase,
      filters.systemId,
    );
    query = query.in(
      'id_equipamento',
      matchedIds.length > 0 ? matchedIds : [EMPTY_UUID],
    );
  }

  if (filters.equipmentTypeId) {
    query = query.eq('id_equipamento', filters.equipmentTypeId);
  }

  if (filters.config && filters.config !== 'TODOS') {
    query = query.eq('config', filters.config === 'SI');
  }

  if (filters.city) {
    const matchedPropIds = propertyScope.properties
      .filter(p => p.city === filters.city)
      .map(p => p.id);
    query = query.in(
      'id_property',
      matchedPropIds.length > 0 ? matchedPropIds : [EMPTY_UUID],
    );
  }

  if (filters.frecuencia) {
    const matchedTypeIds = equipmentTypes
      .filter(t => t.frecuencia === filters.frecuencia)
      .map(t => t.id);
    query = query.in(
      'id_equipamento',
      matchedTypeIds.length > 0 ? matchedTypeIds : [EMPTY_UUID],
    );
  }

  if (filters.fases) {
    const selectedType = equipmentTypes.find(
      t => t.id === filters.equipmentTypeId,
    );
    const isElectricalPanel = selectedType?.abreviatura === 'TBELEC';
    if (isElectricalPanel) {
      query = query.eq(
        'equipment_detail->detalle_tecnico->>fases',
        filters.fases,
      );
    } else {
      query = query.eq('equipment_detail->>fases', filters.fases);
    }
  }

  if (filters.voltaje) {
    const selectedType = equipmentTypes.find(
      t => t.id === filters.equipmentTypeId,
    );
    const isElectricalPanel = selectedType?.abreviatura === 'TBELEC';
    if (isElectricalPanel) {
      query = query.eq(
        'equipment_detail->detalle_tecnico->>voltaje',
        filters.voltaje,
      );
    } else {
      query = query.ilike(
        'equipment_detail->>voltaje',
        `%${filters.voltaje.trim()}%`,
      );
    }
  }

  if (filters.tipoTablero) {
    query = query.eq(
      'equipment_detail->detalle_tecnico->>tipo_tablero',
      filters.tipoTablero,
    );
  }

  if (filters.marca) {
    query = query.ilike(
      'equipment_detail->>marca',
      `%${filters.marca.trim()}%`,
    );
  }

  if (filters.modelo) {
    query = query.ilike(
      'equipment_detail->>modelo',
      `%${filters.modelo.trim()}%`,
    );
  }

  if (filters.serie) {
    query = query.ilike(
      'equipment_detail->>serie',
      `%${filters.serie.trim()}%`,
    );
  }

  if (filters.capacidad) {
    query = query.ilike(
      'equipment_detail->>capacidad',
      `%${filters.capacidad.trim()}%`,
    );
  }

  if (filters.potencia) {
    query = query.ilike(
      'equipment_detail->>potencia',
      `%${filters.potencia.trim()}%`,
    );
  }

  if (filters.rpm) {
    query = query.ilike('equipment_detail->>rpm', `%${filters.rpm.trim()}%`);
  }

  if (filters.presion) {
    query = query.ilike(
      'equipment_detail->>presion',
      `%${filters.presion.trim()}%`,
    );
  }

  if (filters.refrigerante) {
    query = query.eq('equipment_detail->>refrigerante', filters.refrigerante);
  }

  if (filters.tipo) {
    query = query.or(
      `equipment_detail->>tipo.eq.${filters.tipo},equipment_detail->>tipo_bomba.eq.${filters.tipo}`,
    );
  }

  if (filters.subtipo) {
    query = query.or(
      `equipment_detail->>subtipo.eq.${filters.subtipo},equipment_detail->>sub_tipo.eq.${filters.subtipo},equipment_detail->>tipo_bomba.eq.${filters.subtipo}`,
    );
  }

  if (filters.tieneVdf && filters.tieneVdf !== 'TODOS') {
    query = query.eq(
      'equipment_detail->>tiene_vdf',
      filters.tieneVdf === 'SI' ? 'true' : 'false',
    );
  }

  if (filters.anioOperacion) {
    query = query.or(
      OPERATION_YEAR_KEYS.map(
        key => `equipment_detail->>${key}.eq.${filters.anioOperacion}`,
      ).join(','),
    );
  }

  for (const filter of ADDITIONAL_DETAIL_FILTERS) {
    const value = filters.detailFilters?.[filter.key];
    if (value) query = query.eq(getDetailJsonPath(filter.key), value);
  }

  if (search) {
    query = query.or(
      `ubicacion.ilike.%${search}%,detalle_ubicacion.ilike.%${search}%`,
    );
  }

  const allRows: AdminEquipmentExportRow[] = [];
  const batchSize = 1000;
  let from = 0;

  while (true) {
    const { data, error } = await query.range(from, from + batchSize - 1);
    if (error) throw error;

    const rows = (data ?? []).map(item => {
      const property = item.id_property
        ? propertiesById.get(item.id_property)
        : null;
      const equipmentType = item.id_equipamento
        ? equipmentTypesById.get(item.id_equipamento)
        : null;
      const detail =
        item.equipment_detail && typeof item.equipment_detail === 'object'
          ? (item.equipment_detail as Record<string, unknown>)
          : null;

      const tipo = getEquipmentDetailType(detail, equipmentType?.abreviatura);
      const rawSubtipo = detail
        ? detail.subtipo ||
          detail.sub_tipo ||
          (detail.tipo && detail.tipo !== detail.tipo_bomba
            ? detail.tipo_bomba
            : null)
        : null;

      return {
        id: item.id,
        codigo: item.codigo ?? null,
        propertyName: property?.name ?? 'Sin inmueble',
        equipmentName: equipmentType?.nombre ?? 'Sin tipo',
        tipo: tipo || null,
        subtipo:
          typeof rawSubtipo === 'string' && rawSubtipo.trim()
            ? rawSubtipo.trim()
            : null,
        ubicacion: item.ubicacion ?? null,
        detalle_ubicacion: item.detalle_ubicacion ?? null,
        estatus: item.estatus ?? null,
        config: item.config ?? null,
        technicalDetails: extractTechnicalDetails(detail),
        componentesResumen: summarizeComponents(detail),
        rawDetail: detail,
      };
    });

    allRows.push(...rows);

    if ((data ?? []).length < batchSize) {
      break;
    }

    from += batchSize;
  }

  return allRows;
}

export function summarizeComponents(
  detail: Record<string, unknown> | null,
): string | null {
  if (!detail) return null;
  const parts: string[] = [];

  if (Array.isArray(detail.itgs) && detail.itgs.length > 0) {
    const itgSummaries = detail.itgs.map(
      (itg: Record<string, unknown>, index: number) => {
        const label = itg.prefijo || `ITG-${index + 1}`;
        const amp = itg.amperaje ? `${itg.amperaje}A` : '';
        const phases = itg.fases ? `${itg.fases}F` : '';
        const specs = [phases, amp].filter(Boolean).join(' ');
        const itmCount = Array.isArray(itg.itms) ? itg.itms.length : 0;
        const feeds = itg.suministra ? ` [${itg.suministra}]` : '';
        return `${label}${specs ? ` (${specs})` : ''}${feeds}: ${itmCount} ITMs`;
      },
    );
    parts.push(`ITGs: ${itgSummaries.join('; ')}`);
  }

  if (Array.isArray(detail.componentes) && detail.componentes.length > 0) {
    const compSummaries = detail.componentes.map(
      (comp: Record<string, unknown>) => {
        const type = comp.tipo || 'Componente';
        const count = Array.isArray(comp.items) ? comp.items.length : 0;
        return `${type} (${count})`;
      },
    );
    parts.push(`Componentes: ${compSummaries.join(', ')}`);
  }

  if (
    detail.condiciones_especiales &&
    typeof detail.condiciones_especiales === 'object'
  ) {
    const active = Object.entries(
      detail.condiciones_especiales as Record<string, boolean>,
    )
      .filter(([, val]) => val === true)
      .map(([key]) =>
        key
          .replace(/([A-Z])/g, ' $1')
          .replace(/_/g, ' ')
          .trim(),
      );
    if (active.length > 0) {
      parts.push(`Condiciones: ${active.join(', ')}`);
    }
  }

  return parts.length > 0 ? parts.join(' | ') : null;
}

export function extractTechnicalDetails(
  detail: Record<string, unknown> | null,
): Record<string, string | number | boolean | null> {
  if (!detail) return {};
  const result: Record<string, string | number | boolean | null> = {};

  const getStr = (val: unknown): string | null => {
    if (val === null || val === undefined || val === '') return null;
    if (typeof val === 'boolean') return val ? 'Sí' : 'No';
    return String(val).trim();
  };

  const getBoolStr = (val: unknown): string | null => {
    if (val === true || val === 'true') return 'Sí';
    if (val === false || val === 'false') return 'No';
    return getStr(val);
  };

  const tech =
    detail.detalle_tecnico && typeof detail.detalle_tecnico === 'object'
      ? (detail.detalle_tecnico as Record<string, unknown>)
      : {};

  // Standard Known Technical Fields
  result['marca'] = getStr(detail.marca);
  result['modelo'] = getStr(detail.modelo);
  result['serie'] = getStr(detail.serie);
  result['capacidad'] = getStr(
    detail.capacidad ||
      detail.capacidad_bomba ||
      detail.capacidad_motor ||
      detail.capacidad_enfriamiento ||
      detail.capacidad_flujo,
  );
  result['potencia'] = getStr(detail.potencia);
  result['voltaje'] = getStr(detail.voltaje || tech.voltaje);
  result['fases'] = getStr(detail.fases || tech.fases);
  result['rpm'] = getStr(detail.rpm);
  result['presion'] = getStr(detail.presion);
  result['refrigerante'] = getStr(
    detail.refrigerante || detail.tipo_refrigerante,
  );
  result['tiene_vdf'] = getBoolStr(
    detail.tiene_vdf ??
      (detail.vdf as Record<string, unknown> | undefined)?.tiene_vdf,
  );
  result['anio_operacion'] = getStr(
    detail.anio_operacion ||
      detail.ano_operacion ||
      detail.anio_operacion_motor ||
      detail.ano_operacion_motor,
  );
  result['tipo_tablero'] = getStr(detail.tipo_tablero || tech.tipo_tablero);
  result['rotulo'] = getStr(detail.rotulo);
  result['numero_unidad'] = getStr(detail.numero_unidad);
  result['tipo_compresor'] = getStr(detail.tipo_compresor);
  result['tipo_sistema'] = getStr(detail.tipo_sistema);
  result['estado_sistema'] = getStr(detail.estado_sistema);
  result['tipo_transferencia'] = getStr(detail.tipo_transferencia);
  result['tipo_vidrio'] = getStr(detail.tipo_vidrio);
  result['software_marca'] = getStr(detail.software_marca);
  result['sistema_operacion'] = getStr(detail.sistema_operacion);
  result['tiene_servidor'] = getBoolStr(detail.tiene_servidor);

  // Sub-JSON objects scanner (e.g. vdf, motor, bomba, compresor, etc.)
  const subObjectsToScan = [
    'vdf',
    'motor',
    'bomba',
    'compresor',
    'evaporador',
    'condensador',
    'generador',
  ];
  for (const subKey of subObjectsToScan) {
    const subObj = detail[subKey];
    if (subObj && typeof subObj === 'object' && !Array.isArray(subObj)) {
      const rec = subObj as Record<string, unknown>;
      for (const [k, v] of Object.entries(rec)) {
        if (k === 'id' || k.endsWith('_id') || k.startsWith('id_')) continue;
        const valStr = getStr(v);
        if (valStr !== null) {
          result[`${subKey}_${k}`] = valStr;
        }
      }
    }
  }

  // Generic Scanner for any other scalar properties in detail
  for (const [k, v] of Object.entries(detail)) {
    if (
      k === 'id' ||
      k.endsWith('_id') ||
      k.startsWith('id_') ||
      k === 'itgs' ||
      k === 'componentes' ||
      k === 'condiciones_especiales' ||
      k === 'detalle_tecnico' ||
      k === 'tipo' ||
      k === 'subtipo' ||
      k === 'sub_tipo' ||
      k === 'tipo_bomba' ||
      subObjectsToScan.includes(k)
    ) {
      continue;
    }

    if (
      typeof v === 'string' ||
      typeof v === 'number' ||
      typeof v === 'boolean'
    ) {
      if (!(k in result) || result[k] === null) {
        result[k] = getStr(v);
      }
    }
  }

  return result;
}
