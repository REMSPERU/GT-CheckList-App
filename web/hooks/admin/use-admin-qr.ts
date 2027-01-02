import { useEffect, useState, type ChangeEvent } from 'react';
import { getSupabaseClient } from '@/lib/supabase-browser';
import { useDebouncedValue } from './use-debounced-value';
import { listAdminEquipmentTypes } from '@/services/admin/equipment-types.service';
import {
  listAdminEquipmentsForQr,
  listQrEquipmentDetailOptions,
} from '@/services/admin/equipments.service';
import {
  listAdminEquipmentProperties,
  listAdminProperties,
} from '@/services/admin/properties.service';
import type {
  AdminEquipmentQrRow,
  AdminEquipmentTypeRow,
  AdminPropertyRow,
} from '@/types/admin';
import type {
  QrConfigState,
  QrLogoRadius,
  QrLogoSize,
  QrPrintSize,
} from '@/components/admin/qr/qr-types';

const STORAGE_KEYS = {
  logo: 'admin-equipment-qr-logo',
  logoSize: 'admin-equipment-qr-logo-size',
  logoRadius: 'admin-equipment-qr-logo-radius',
  printSize: 'admin-equipment-qr-print-size',
} as const;

const LOGO_PRINT_SIZE: Record<QrLogoSize, number> = { normal: 40, large: 48 };
const LOGO_RADIUS: Record<QrLogoRadius, number> = { square: 6, soft: 14 };

function initialQrConfig(): QrConfigState {
  const defaults: QrConfigState = {
    showLogo: true,
    logoDataUrl: null,
    logoSize: 'large',
    logoRadius: 'square',
    printSize: 'normal',
  };
  if (typeof window === 'undefined') return defaults;
  try {
    const stored = localStorage.getItem(STORAGE_KEYS.printSize);
    const size = stored === 'extraCompact' ? 'extra-compact' : stored;
    return {
      ...defaults,
      logoDataUrl: localStorage.getItem(STORAGE_KEYS.logo),
      logoSize:
        localStorage.getItem(STORAGE_KEYS.logoSize) === 'normal'
          ? 'normal'
          : 'large',
      logoRadius:
        localStorage.getItem(STORAGE_KEYS.logoRadius) === 'soft'
          ? 'soft'
          : 'square',
      printSize:
        size &&
        ['mini', 'extra-compact', 'compact', 'normal', 'large'].includes(size)
          ? (size as QrPrintSize)
          : 'normal',
    };
  } catch {
    return defaults;
  }
}

export function useAdminQr() {
  const [items, setItems] = useState<AdminEquipmentQrRow[]>([]);
  const [properties, setProperties] = useState<AdminPropertyRow[]>([]);
  const [systems, setSystems] = useState<{ id: string; nombre: string }[]>([]);
  const [equipmentTypes, setEquipmentTypes] = useState<AdminEquipmentTypeRow[]>(
    [],
  );
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('ACTIVO');
  const [propertyId, setPropertyId] = useState('');
  const [systemId, setSystemId] = useState('');
  const [equipmentTypeId, setEquipmentTypeId] = useState('');
  const [tipo, setTipo] = useState('');
  const [subtipo, setSubtipo] = useState('');
  const [detailOptions, setDetailOptions] = useState<Map<string, string[]>>(
    () => new Map(),
  );
  const [detailFilterError, setDetailFilterError] = useState<string | null>(
    null,
  );
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [config, setConfig] = useState<QrConfigState>(initialQrConfig);
  const debouncedSearch = useDebouncedValue(search, 250);

  useEffect(() => {
    let active = true;
    async function loadOptions() {
      try {
        const supabase = getSupabaseClient();
        const [propertyRows, inventoryProperties, typeRows, systemResult] =
          await Promise.all([
            listAdminProperties(supabase),
            listAdminEquipmentProperties(supabase),
            listAdminEquipmentTypes(supabase),
            supabase
              .from('sistemas')
              .select('id, nombre')
              .order('nombre', { ascending: true }),
          ]);
        if (!active) return;
        const inventoryPropertyIds = new Set(
          inventoryProperties.map(row => row.id),
        );
        setProperties(
          propertyRows.filter(row => inventoryPropertyIds.has(row.id)),
        );
        setEquipmentTypes(typeRows);
        setSystems(
          (systemResult.data ?? []) as { id: string; nombre: string }[],
        );
      } catch (error) {
        if (active)
          setErrorMessage(
            error instanceof Error
              ? error.message
              : 'No se pudieron cargar los filtros',
          );
      }
    }
    void loadOptions();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!propertyId) return;

    const controller = new AbortController();
    async function loadDetailOptions() {
      try {
        const options = await listQrEquipmentDetailOptions(
          getSupabaseClient(),
          { propertyId, systemId, equipmentTypeId },
          equipmentTypes,
          controller.signal,
        );
        if (!controller.signal.aborted) setDetailOptions(options);
      } catch {
        if (!controller.signal.aborted) {
          setDetailFilterError('No se pudieron cargar los tipos y subtipos');
        }
      }
    }
    void loadDetailOptions();
    return () => controller.abort();
  }, [equipmentTypeId, equipmentTypes, propertyId, systemId]);

  useEffect(() => {
    let active = true;
    async function loadItems() {
      if (!propertyId) {
        setItems([]);
        setIsLoading(false);
        return;
      }
      setIsLoading(true);
      try {
        const rows = await listAdminEquipmentsForQr(
          getSupabaseClient(),
          {
            search: debouncedSearch,
            status,
            propertyId,
            systemId,
            equipmentTypeId,
            tipo,
            subtipo,
          },
          { properties, equipmentTypes },
        );
        if (active) {
          setItems(rows);
          setErrorMessage(null);
        }
      } catch (error) {
        if (active)
          setErrorMessage(
            error instanceof Error
              ? error.message
              : 'No se pudieron cargar los QRs',
          );
      } finally {
        if (active) setIsLoading(false);
      }
    }
    void loadItems();
    return () => {
      active = false;
    };
  }, [
    debouncedSearch,
    equipmentTypeId,
    equipmentTypes,
    properties,
    propertyId,
    status,
    subtipo,
    systemId,
    tipo,
  ]);

  function resetDetailFilters() {
    setTipo('');
    setSubtipo('');
    setDetailOptions(new Map());
    setDetailFilterError(null);
  }
  function changeProperty(nextPropertyId: string) {
    if (propertyId === nextPropertyId) return;
    if (nextPropertyId && !properties.some(row => row.id === nextPropertyId)) {
      return;
    }
    setPropertyId(nextPropertyId);
    setItems([]);
    setIsLoading(Boolean(nextPropertyId));
    resetDetailFilters();
  }
  function changeScope(nextSystemId: string, nextEquipmentTypeId: string) {
    if (systemId === nextSystemId && equipmentTypeId === nextEquipmentTypeId) {
      return;
    }
    setSystemId(nextSystemId);
    setEquipmentTypeId(nextEquipmentTypeId);
    resetDetailFilters();
  }
  function persist(key: string, value: string | null) {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    } catch {
      setErrorMessage(
        'El cambio se aplicó, pero no se pudo guardar en este navegador.',
      );
    }
  }
  function handleLogoChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setErrorMessage('Selecciona una imagen válida para el logo.');
      event.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setConfig(current => ({
          ...current,
          logoDataUrl: reader.result as string,
          showLogo: true,
        }));
        localStorage.setItem(STORAGE_KEYS.logo, reader.result as string);
      }
    };
    reader.onerror = () =>
      setErrorMessage('No se pudo leer la imagen del logo.');
    reader.onerror = () => setErrorMessage('No se pudo leer el logo.');
    reader.readAsDataURL(file);
    event.target.value = '';
  }
  function updateConfig<K extends keyof QrConfigState>(
    key: K,
    value: QrConfigState[K],
    storageKey?: string,
  ) {
    setConfig(current => ({ ...current, [key]: value }));
    if (storageKey) persist(storageKey, String(value));
  }

  return {
    items,
    properties,
    systems,
    equipmentTypes,
    search,
    status,
    propertyId,
    systemId,
    equipmentTypeId,
    tipo,
    subtipo,
    tipos: [...detailOptions.keys()],
    subtipos: detailOptions.get(tipo) ?? [],
    isLoading,
    errorMessage: errorMessage ?? detailFilterError,
    config,
    setSearch,
    setStatus,
    setPropertyId: changeProperty,
    setTipo: (value: string) => {
      setTipo(value);
      setSubtipo('');
    },
    setSubtipo,
    changeScope,
    handleLogoChange,
    setErrorMessage,
    removeLogo: () => {
      setConfig(current => ({ ...current, logoDataUrl: null }));
      persist(STORAGE_KEYS.logo, null);
    },
    setShowLogo: (value: boolean) => updateConfig('showLogo', value),
    setLogoSize: (value: QrLogoSize) =>
      updateConfig('logoSize', value, STORAGE_KEYS.logoSize),
    setLogoRadius: (value: QrLogoRadius) =>
      updateConfig('logoRadius', value, STORAGE_KEYS.logoRadius),
    setPrintSize: (value: QrPrintSize) =>
      updateConfig('printSize', value, STORAGE_KEYS.printSize),
    printLogoSize: LOGO_PRINT_SIZE[config.logoSize],
    logoRadius: LOGO_RADIUS[config.logoRadius],
  };
}
