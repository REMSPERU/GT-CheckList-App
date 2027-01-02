import { collectPages } from './collect-pages';
import type { SupabaseClient } from '@supabase/supabase-js';

import type { HvacSnapshot } from '@/lib/hvac-services';
import type { AdminPropertyRow } from '@/types/admin';

type AdminPropertyStatusFilter = 'active' | 'inactive' | 'all';

export interface PropertyHvacOperability {
  property_id: string;
  percent: number | null;
  assessed_assets: number;
  hvac_assets: number;
  coverage: number | null;
  basis: 'weight' | 'assets' | 'category';
  snapshot?: HvacSnapshot | null;
}

export async function listPropertyHvacOperability(
  supabase: SupabaseClient,
  propertyId?: string,
): Promise<PropertyHvacOperability[]> {
  const { data, error } = await supabase.rpc('get_gema_property_indicators', {
    p_property: propertyId ?? null,
  });
  if (error) throw error;
  return (data ?? []) as PropertyHvacOperability[];
}

export interface PropertyAssetLocation {
  id: string;
  tipo: string | null;
  ubicacion: string | null;
  detalle_ubicacion: string | null;
}

export async function listPropertyAssetLocations(
  supabase: SupabaseClient,
  propertyId: string,
  ids: string[],
) {
  const rows: PropertyAssetLocation[] = [];
  // Keep the URL below proxy limits, even for large inventories.
  for (let start = 0; start < ids.length; start += 80) {
    const { data, error } = await supabase
      .from('equipos')
      .select('id, ubicacion, detalle_ubicacion, tipo:equipment_detail->>tipo')
      .eq('id_property', propertyId)
      .in('id', ids.slice(start, start + 80));
    if (error) throw error;
    rows.push(...(data ?? []));
  }
  return rows;
}

export async function listAdminProperties(
  supabase: SupabaseClient,
  status: AdminPropertyStatusFilter = 'active',
  equipmentTypeId?: string,
): Promise<AdminPropertyRow[]> {
  let query = supabase
    .from('properties')
    .select(
      'id, code, name, address, city, image_url, floor, basement, is_active',
    )
    .order('name', { ascending: true })
    .order('id');

  if (status === 'active') {
    query = query.eq('is_active', true);
  }

  if (status === 'inactive') {
    query = query.eq('is_active', false);
  }

  if (equipmentTypeId) {
    const { data: equiposData, error: equiposError } = await supabase
      .from('equipos')
      .select('id_property')
      .eq('id_equipamento', equipmentTypeId);

    if (equiposError) throw equiposError;

    const propertyIds = Array.from(
      new Set(
        (equiposData ?? [])
          .map(e => e.id_property)
          .filter((id): id is string => !!id),
      ),
    );

    if (propertyIds.length === 0) {
      query = query.eq('id', '00000000-0000-0000-0000-000000000000');
    } else {
      query = query.in('id', propertyIds);
    }
  }

  return collectPages((from, to) => query.range(from, to));
}

/** Active property scope used exclusively by the equipment inventory. */
export async function listAdminEquipmentProperties(
  supabase: SupabaseClient,
): Promise<AdminPropertyRow[]> {
  const { data, error } = await supabase.rpc(
    'list_equipment_active_properties',
  );

  if (error) throw error;
  return (data ?? []) as AdminPropertyRow[];
}

export async function getAdminProperty(
  supabase: SupabaseClient,
  propertyId: string,
): Promise<AdminPropertyRow | null> {
  const { data, error } = await supabase
    .from('properties')
    .select(
      'id, code, name, address, city, image_url, floor, basement, is_active',
    )
    .eq('id', propertyId)
    .maybeSingle();

  if (error) throw error;
  return data as AdminPropertyRow | null;
}

export async function createAdminProperty(
  supabase: SupabaseClient,
  property: Omit<AdminPropertyRow, 'id'>,
): Promise<AdminPropertyRow> {
  const { data, error } = await supabase
    .from('properties')
    .insert({
      id: crypto.randomUUID(),
      name: property.name,
      address: property.address,
      city: property.city,
      code: property.code || null,
      image_url: property.image_url || null,
      floor: property.floor !== undefined ? property.floor : null,
      basement: property.basement !== undefined ? property.basement : null,
      is_active: property.is_active !== undefined ? property.is_active : true,
    })
    .select()
    .single();

  if (error) throw error;
  return data as AdminPropertyRow;
}

export async function updateAdminProperty(
  supabase: SupabaseClient,
  propertyId: string,
  property: Partial<Omit<AdminPropertyRow, 'id'>>,
): Promise<AdminPropertyRow> {
  const { data, error } = await supabase
    .from('properties')
    .update({
      name: property.name,
      address: property.address,
      city: property.city,
      code: property.code !== undefined ? property.code || null : undefined,
      image_url: property.image_url,
      floor: property.floor !== undefined ? property.floor : undefined,
      basement: property.basement !== undefined ? property.basement : undefined,
      is_active:
        property.is_active !== undefined ? property.is_active : undefined,
    })
    .eq('id', propertyId)
    .select()
    .single();

  if (error) throw error;
  return data as AdminPropertyRow;
}

export async function updateAdminPropertyImage(
  supabase: SupabaseClient,
  propertyId: string,
  imageUrl: string,
): Promise<void> {
  const { error } = await supabase
    .from('properties')
    .update({ image_url: imageUrl })
    .eq('id', propertyId);

  if (error) {
    throw new Error(
      `Error al actualizar la imagen del inmueble: ${error.message}`,
    );
  }
}

/** Sugerencias limitadas a los inmuebles visibles para la sesión. */
export async function listPropertyCities(
  supabase: SupabaseClient,
  signal: AbortSignal,
): Promise<string[]> {
  const { data } = await supabase
    .from('properties')
    .select('city')
    .order('city')
    .abortSignal(signal);
  const cities = new Set<string>();
  for (const row of data ?? []) {
    const city = row.city?.trim();
    if (city) cities.add(city);
  }
  return [...cities];
}
