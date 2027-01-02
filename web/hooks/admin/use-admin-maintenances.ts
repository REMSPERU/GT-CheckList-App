import { useDebouncedValue } from './use-debounced-value';
import { useEffect, useMemo, useState } from 'react';
import { useListFilters } from './use-list-filters';

import { getSupabaseClient } from '@/lib/supabase-browser';
import { listAdminEquipmentTypes } from '@/services/admin/equipment-types.service';
import { listAdminMaintenanceSessions } from '@/services/admin/maintenances.service';
import { listAdminProperties } from '@/services/admin/properties.service';
import type {
  AdminEquipmentTypeRow,
  AdminMaintenanceSessionRow,
  AdminPropertyRow,
} from '@/types/admin';
import { normalizeSearchText } from '@/utils/search';

export function useAdminMaintenances() {
  const { searchParams, updateUrlParams, search, setSearch } = useListFilters();

  const [items, setItems] = useState<AdminMaintenanceSessionRow[]>([]);
  const status = searchParams.get('status') || 'TODOS';
  const propertyId = searchParams.get('property') || '';
  const equipmentTypeId = searchParams.get('eqType') || '';
  const startDate = searchParams.get('start') || '';
  const endDate = searchParams.get('end') || '';

  const [properties, setProperties] = useState<AdminPropertyRow[]>([]);
  const [equipmentTypes, setEquipmentTypes] = useState<AdminEquipmentTypeRow[]>(
    [],
  );

  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const debouncedSearch = useDebouncedValue(search, 250);

  // Load filter options once on mount
  useEffect(() => {
    let isMounted = true;

    async function loadFilterOptions() {
      try {
        const supabase = getSupabaseClient();
        const [props, types] = await Promise.all([
          listAdminProperties(supabase),
          listAdminEquipmentTypes(supabase),
        ]);
        if (isMounted) {
          setProperties(props);
          setEquipmentTypes(types);
        }
      } catch (error) {
        console.error('Error loading filter options:', error);
      }
    }

    void loadFilterOptions();

    return () => {
      isMounted = false;
    };
  }, []);

  // Fetch sessions when filter parameters change
  useEffect(() => {
    let isMounted = true;

    async function loadSessions() {
      try {
        setIsLoading(true);
        setErrorMessage(null);
        const supabase = getSupabaseClient();
        const result = await listAdminMaintenanceSessions(supabase, {
          status,
          propertyId,
          equipmentTypeId,
          startDate,
          endDate,
        });

        if (isMounted) {
          setItems(result);
        }
      } catch (error) {
        if (isMounted) {
          setErrorMessage(
            error instanceof Error
              ? error.message
              : 'No se pudieron cargar las sesiones de mantenimiento',
          );
        }
      } finally {
        if (isMounted) setIsLoading(false);
      }
    }

    void loadSessions();

    return () => {
      isMounted = false;
    };
  }, [status, propertyId, equipmentTypeId, startDate, endDate]);

  // Apply client-side search across multiple fields
  const filteredItems = useMemo(() => {
    const query = normalizeSearchText(debouncedSearch);

    return items.filter(item => {
      const matchesSearch =
        !query ||
        [
          item.nombre || '',
          item.descripcion || '',
          item.propertyName || '',
          ...(item.equipmentCodes || []),
          ...(item.equipmentTypes || []),
        ].some(value => normalizeSearchText(value).includes(query));

      return matchesSearch;
    });
  }, [items, debouncedSearch]);

  const handleClearFilters = () => {
    updateUrlParams({
      search: '',
      status: 'TODOS',
      property: '',
      eqType: '',
      start: '',
      end: '',
    });
  };

  return {
    filteredItems,
    search,
    setSearch,
    status,
    setStatus: (value: string) => updateUrlParams({ status: value }),
    propertyId,
    setPropertyId: (value: string) => updateUrlParams({ property: value }),
    equipmentTypeId,
    setEquipmentTypeId: (value: string) => updateUrlParams({ eqType: value }),
    startDate,
    setStartDate: (value: string) => updateUrlParams({ start: value }),
    endDate,
    setEndDate: (value: string) => updateUrlParams({ end: value }),
    properties,
    equipmentTypes,
    clearFilters: handleClearFilters,
    isLoading,
    errorMessage,
  };
}
