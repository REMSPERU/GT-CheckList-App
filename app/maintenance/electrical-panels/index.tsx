import { useMirrorRevision } from '@/services/sync-notifications';
import { useLocalSearchParams, useRouter, useFocusEffect } from 'expo-router';
import { View, StyleSheet, Text, Pressable, TextInput } from 'react-native';
import {
  SafeAreaView,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Ionicons, Feather } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { Colors } from '@/constants/theme';
import { EquipmentList } from '@/components/maintenance/EquipmentList';
import {
  EquipmentFilterModal,
  FilterState,
} from '@/components/maintenance/EquipmentFilterModal';
import type {
  EquipamentoResponse,
  TableroElectricoResponse,
} from '@/types/api';
import { DatabaseService } from '@/services/database';
import { syncService } from '@/services/sync';
import { syncQueue } from '@/services/sync-queue';
import { useUserRole } from '@/hooks/use-user-role';

// Constants
const REFRESH_TIMEOUT_MS = 10000; // 10 seconds timeout for refresh
const PANEL_TYPE_LABELS = ['Todos', 'Autosoportado', 'Distribucion'] as const;

interface BuildingParam {
  id: string;
  name: string;
  address?: string;
  image_url?: string;
}

function parseJsonParam<T>(value: string | string[] | undefined): T | null {
  const rawValue = Array.isArray(value) ? value[0] : value;
  if (typeof rawValue !== 'string') return null;

  try {
    return JSON.parse(rawValue) as T;
  } catch {
    return null;
  }
}

function getSingleParam(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

const log = (...args: unknown[]) => {
  if (__DEV__) {
    console.log(...args);
  }
};

export default function ElectricalPanelsScreen() {
  const mirrorRevision = useMirrorRevision();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams();
  const [building, setBuilding] = useState<BuildingParam | null>(null);
  const [equipamento, setEquipamento] = useState<EquipamentoResponse | null>(
    null,
  );
  const [panels, setPanels] = useState<TableroElectricoResponse[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isError, setIsError] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const [filterType, setFilterType] = useState<string | undefined>(undefined);
  const [searchTerm, setSearchTerm] = useState('');
  const [showFilterModal, setShowFilterModal] = useState(false);
  const [filterConfig, setFilterConfig] = useState<boolean | null>(null);
  const [filterLocations, setFilterLocations] = useState<string[]>([]);

  // Temp state for panel type filter (electrical panels specific)
  const [tempFilterType, setTempFilterType] = useState<string | undefined>(
    undefined,
  );

  // Force re-render when sync queue changes
  const [, setSyncQueueVersion] = useState(0);

  // Role-based permissions
  const { canScheduleMaintenance } = useUserRole();

  // Navigation lock to prevent double presses
  const navigationLockRef = useRef(false);

  useEffect(() => {
    const buildingId = getSingleParam(params.buildingId);
    const buildingName = getSingleParam(params.buildingName);
    const buildingAddress = getSingleParam(params.buildingAddress);
    const buildingImageUrl = getSingleParam(params.buildingImageUrl);

    const equipamentoId = getSingleParam(params.equipamentoId);
    const equipamentoNombre = getSingleParam(params.equipamentoNombre);
    const equipamentoFrecuencia = getSingleParam(params.equipamentoFrecuencia);
    const equipamentoAbreviatura = getSingleParam(
      params.equipamentoAbreviatura,
    );

    if (buildingId && buildingName) {
      setBuilding({
        id: buildingId,
        name: buildingName,
        image_url: buildingImageUrl,
        address: buildingAddress,
      });
    } else {
      const parsedBuilding = parseJsonParam<BuildingParam>(params.building);
      if (parsedBuilding) {
        setBuilding(parsedBuilding);
      }
    }

    if (equipamentoId && equipamentoNombre) {
      setEquipamento({
        id: equipamentoId,
        nombre: equipamentoNombre,
        frecuencia: equipamentoFrecuencia ?? 'MENSUAL',
        abreviatura: equipamentoAbreviatura ?? '',
      } as EquipamentoResponse);
    } else {
      const parsedEquipamento = parseJsonParam<EquipamentoResponse>(
        params.equipamento,
      );
      if (parsedEquipamento) {
        setEquipamento(parsedEquipamento);
      }
    }
  }, [
    params.building,
    params.buildingAddress,
    params.buildingId,
    params.buildingImageUrl,
    params.buildingName,
    params.equipamento,
    params.equipamentoAbreviatura,
    params.equipamentoFrecuencia,
    params.equipamentoId,
    params.equipamentoNombre,
  ]);

  const loadedScope = useRef<string | null>(null);
  const loadData = useCallback(async () => {
    if (!building?.id) return;
    const scope = building.id + '/' + (equipamento?.id ?? '');
    setIsLoading(loadedScope.current !== scope);
    setError(null);
    setIsError(false);
    try {
      const data = await DatabaseService.getElectricalPanelsByProperty(
        building.id,
        {
          type: filterType,
          search: searchTerm,
          config: filterConfig,
          locations: filterLocations,
          equipamentoId: equipamento?.id,
        },
      );
      setPanels(data);
    } catch (err) {
      console.error('Error loading electrical panels:', err);
      setError(err as Error);
      setIsError(true);
    } finally {
      loadedScope.current = scope;
      setIsLoading(false);
    }
  }, [
    building?.id,
    equipamento?.id,
    filterType,
    searchTerm,
    filterConfig,
    filterLocations,
  ]);

  // Subscribe to sync queue changes to update UI when sync status changes
  useEffect(() => {
    const unsubscribe = syncQueue.subscribe(() => {
      setSyncQueueVersion(v => v + 1);
      // Data will reload via the loadData effect
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Reload data when screen comes into focus (e.g., after configuration)
  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [loadData, mirrorRevision]),
  );

  /**
   * Pull-to-refresh with timeout protection
   * - Timeout after 10 seconds to prevent hanging on slow/unstable internet
   * - Always loads from local DB regardless of sync success
   */
  const onRefresh = useCallback(async () => {
    setIsRefreshing(true);

    try {
      // Race between pullData and timeout
      await new Promise<void>(async (resolve, reject) => {
        const timeoutId = setTimeout(() => {
          reject(new Error('Refresh timeout'));
        }, REFRESH_TIMEOUT_MS);

        try {
          await syncService.syncNow();
          clearTimeout(timeoutId);
          resolve();
        } catch (err) {
          clearTimeout(timeoutId);
          reject(err);
        }
      });
      log('[REFRESH] Sync completed successfully');
    } catch (err) {
      // Timeout or network error - proceed with local data
      const message = err instanceof Error ? err.message : String(err);
      if (message === 'Refresh timeout') {
        log('[REFRESH] Timeout reached, using local data');
      } else {
        log('[REFRESH] Sync failed, using local data:', message);
      }
    } finally {
      // Always reload from local DB (single source of truth)
      await loadData();
      setIsRefreshing(false);
    }
  }, [loadData]);

  // Extract unique locations from panels for filter options
  const availableLocations = useMemo(() => {
    return panels.map(panel => panel.ubicacion).filter(Boolean);
  }, [panels]);

  // Multi-selection state
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [selectedPanelIds, setSelectedPanelIds] = useState<Set<string>>(
    new Set(),
  );

  const toggleSelection = useCallback(
    (panelId: string) => {
      // Only allow selection if user can schedule maintenance
      if (!canScheduleMaintenance) return;

      const newSelected = new Set(selectedPanelIds);
      if (newSelected.has(panelId)) {
        newSelected.delete(panelId);
        if (newSelected.size === 0) {
          setIsSelectionMode(false);
        }
      } else {
        newSelected.add(panelId);
        setIsSelectionMode(true);
      }
      setSelectedPanelIds(newSelected);
    },
    [canScheduleMaintenance, selectedPanelIds],
  );

  const handleSelectAll = useCallback(() => {
    if (selectedPanelIds.size === panels.filter(p => p.config).length) {
      setSelectedPanelIds(new Set());
      setIsSelectionMode(false);
    } else {
      const allConfiguredIds = panels.filter(p => p.config).map(p => p.id);
      setSelectedPanelIds(new Set(allConfiguredIds));
      setIsSelectionMode(true);
    }
  }, [selectedPanelIds.size, panels]);

  const handlePanelPress = (panel: TableroElectricoResponse) => {
    // Prevent double taps
    if (navigationLockRef.current) return;
    navigationLockRef.current = true;

    // Release lock after a reasonable delay (e.g., 1000ms)
    setTimeout(() => {
      navigationLockRef.current = false;
    }, 1000);

    // Defer the heavy JSON.stringify and navigation to allow the touch ripple
    // to render immediately and prevent the UI from freezing.
    requestAnimationFrame(() => {
      // Small timeout to give the JS thread a tiny bit of breathing room
      setTimeout(() => {
        if (!panel.config) {
          router.push({
            pathname: '/maintenance/electrical-panels/configuration',
            params: {
              panelId: panel.id,
              buildingId: building?.id ?? '',
              buildingName: building?.name ?? '',
              buildingImageUrl: building?.image_url ?? '',
            },
          });
          return;
        }

        router.push({
          pathname: '/maintenance/electrical-panels/detail',
          params: {
            panelId: panel.id,
          },
        });
      }, 50);
    });
  };

  const handleScheduleMaintenance = useCallback(() => {
    router.push({
      pathname: '/maintenance/schedule-maintenance',
      params: {
        count: selectedPanelIds.size,
        ids: Array.from(selectedPanelIds).join(','),
        buildingName: building?.name,
        buildingImageUrl: building?.image_url,
      },
    });
  }, [router, selectedPanelIds, building?.name, building?.image_url]);

  const handleOpenFilter = useCallback(() => {
    setTempFilterType(filterType);
    setShowFilterModal(true);
  }, [filterType]);

  const handleApplyFilter = useCallback(
    (filters: FilterState) => {
      setFilterConfig(filters.config);
      setFilterLocations(filters.locations);
      setFilterType(tempFilterType);
    },
    [tempFilterType],
  );

  const handleCloseFilter = useCallback(() => {
    setShowFilterModal(false);
  }, []);

  /** Stable render helpers for EquipmentList */
  const renderLabel = useCallback(
    (panel: TableroElectricoResponse) =>
      panel.equipment_detail?.rotulo || panel.codigo || 'N/A',
    [],
  );

  const renderSubtitle = useCallback(
    (panel: TableroElectricoResponse) => panel.codigo || null,
    [],
  );

  /**
   * Manual retry sync for a specific panel
   */
  const handleRetrySync = useCallback(async (panelId: string) => {
    log('[RETRY] Manual retry requested for panel:', panelId);
    const success = await syncQueue.retryItem(panelId, 'panel_config');
    if (success) {
      log('[RETRY] Sync successful, reloading data...');
    }
    // Data will be reloaded via syncQueue subscription
  }, []);

  /**
   * Check if panel is in auto-retry mode
   */
  const isAutoRetrying = useCallback((panelId: string): boolean => {
    return syncQueue.isAutoRetrying(panelId, 'panel_config');
  }, []);

  /**
   * Check if panel needs manual retry
   */
  const needsManualRetry = useCallback((panelId: string): boolean => {
    return syncQueue.needsManualRetry(panelId, 'panel_config');
  }, []);

  // Panel type filter chips (electrical panels specific) — memoized to avoid
  // re-creating JSX on every parent render.
  const PanelTypeFilter = useMemo(
    () => (
      <View>
        <Text style={styles.filterLabel}>Tipo de Tablero</Text>
        <View style={styles.filterOptions}>
          {PANEL_TYPE_LABELS.map(label => {
            const typeValue =
              label === 'Todos' ? undefined : label.toUpperCase();
            const isActive = tempFilterType === typeValue;

            return (
              <Pressable
                key={label}
                style={[
                  styles.filterOptionChip,
                  isActive && styles.activeFilterOptionChip,
                ]}
                onPress={() => setTempFilterType(typeValue)}>
                <Text
                  style={[
                    styles.filterOptionText,
                    isActive && styles.activeFilterOptionText,
                  ]}>
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    ),
    [tempFilterType],
  );

  return (
    <SafeAreaView style={styles.container}>
      {/* Header with Building Image */}
      <View style={styles.headerContainer}>
        {building?.image_url ? (
          <Image
            source={{ uri: building.image_url }}
            style={styles.headerImage}
            contentFit="cover"
            cachePolicy="disk"
            placeholder={{ blurhash: 'L6PZfSi_.AyE_3t7t7R**0o#DgR4' }}
            transition={300}
          />
        ) : (
          <View style={styles.headerPlaceholder} />
        )}
        <View style={styles.headerOverlay} />
        <SafeAreaView edges={['top']} style={styles.headerContent}>
          <View style={styles.headerTopRow}>
            <Pressable
              style={({ pressed }) => [
                styles.backButton,
                pressed && styles.pressed,
              ]}
              onPress={() => router.back()}
              accessibilityRole="button">
              <Ionicons name="chevron-back" size={24} color="#fff" />
            </Pressable>
            <Text style={styles.headerTitle}>
              {building?.name || 'Tableros Eléctricos'}
            </Text>
            <View style={styles.headerSpacer} />
          </View>
        </SafeAreaView>
      </View>

      {/* Search Bar - Fixed under image header */}
      <View style={styles.searchBarContainer}>
        <View style={styles.searchInputContainer}>
          <Feather name="search" size={18} color={Colors.light.tint} />
          <TextInput
            style={styles.searchInput}
            placeholder="Buscar por código o rótulo"
            placeholderTextColor="#9CA3AF"
            value={searchTerm}
            onChangeText={setSearchTerm}
          />
        </View>
        <Pressable
          style={({ pressed }) => [
            styles.filterButton,
            (filterConfig !== null ||
              filterLocations.length > 0 ||
              filterType) &&
              styles.filterButtonActive,
            pressed && styles.pressed,
          ]}
          onPress={handleOpenFilter}
          accessibilityRole="button">
          <Feather
            name="filter"
            size={18}
            color={
              filterConfig !== null || filterLocations.length > 0 || filterType
                ? '#fff'
                : '#4B5563'
            }
          />
        </Pressable>
      </View>

      <EquipmentList<TableroElectricoResponse>
        items={panels}
        isLoading={isLoading}
        isError={isError}
        errorMessage={
          error?.message || 'Error al cargar los tableros eléctricos'
        }
        emptyMessage="No hay tableros eléctricos disponibles con este filtro."
        loadingMessage="Cargando tableros eléctricos..."
        selectedIds={selectedPanelIds}
        onToggleSelection={canScheduleMaintenance ? toggleSelection : undefined}
        onItemPress={handlePanelPress}
        renderLabel={renderLabel}
        renderSubtitle={renderSubtitle}
        onRetrySync={handleRetrySync}
        isAutoRetrying={isAutoRetrying}
        needsManualRetry={needsManualRetry}
        refreshing={isRefreshing}
        onRefresh={onRefresh}
        ListHeaderComponent={
          <>
            {/* Select All Row */}
            {isSelectionMode && (
              <View style={styles.selectAllRow}>
                <Pressable
                  onPress={handleSelectAll}
                  style={({ pressed }) => [
                    styles.selectAllButton,
                    pressed && styles.pressed,
                  ]}
                  accessibilityRole="button">
                  <Text style={styles.selectAllText}>
                    {selectedPanelIds.size ===
                    panels.filter(p => p.config).length
                      ? 'Deseleccionar todos'
                      : 'Seleccionar todos'}
                  </Text>
                </Pressable>
              </View>
            )}
          </>
        }
        contentContainerStyle={[
          styles.listContent,
          { paddingBottom: 112 + insets.bottom },
        ]}
      />

      {/* Floating Action Bar for Scheduling - only for SUPERVISOR/SUPERADMIN */}
      {canScheduleMaintenance &&
        isSelectionMode &&
        selectedPanelIds.size > 0 && (
          <View style={[styles.fabContainer, { bottom: 16 + insets.bottom }]}>
            <Pressable
              style={styles.fabButton}
              onPress={handleScheduleMaintenance}
              accessibilityRole="button">
              <Text style={styles.fabText}>
                Programar Mantenimiento ({selectedPanelIds.size})
              </Text>
              <Ionicons
                name="calendar"
                size={20}
                color="white"
                style={styles.fabIcon}
              />
            </Pressable>
          </View>
        )}

      {/* Filter Modal */}
      <EquipmentFilterModal
        visible={showFilterModal}
        onClose={handleCloseFilter}
        onApply={handleApplyFilter}
        initialFilters={{ config: filterConfig, locations: filterLocations }}
        title="Filtrar Tableros"
        availableLocations={availableLocations}
        additionalFilters={PanelTypeFilter}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F3F4F6',
  },
  // Header styles
  headerContainer: {
    minHeight: 100,
    height: 100,
    position: 'relative',
    overflow: 'hidden',
  },
  headerImage: {
    ...StyleSheet.absoluteFill,
    width: '100%',
    height: '100%',
  },
  headerPlaceholder: {
    ...StyleSheet.absoluteFill,
    backgroundColor: '#1F2937',
  },
  headerOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.4)',
  },
  headerContent: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'center',
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  headerSpacer: {
    width: 40,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(0,0,0,0.3)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerTitle: {
    flex: 1,
    fontSize: 20,
    fontWeight: 'bold',
    color: '#FFFFFF',
    textAlign: 'center',
    textShadowColor: 'rgba(0, 0, 0, 0.5)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  // Search Bar styles
  searchBarContainer: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 10,
    backgroundColor: '#F9FAFB',
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
  },
  searchInputContainer: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    paddingHorizontal: 14,
    height: 48,
    borderWidth: 1,
    borderColor: Colors.light.tint,
    shadowColor: Colors.light.tint,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 2,
  },
  searchInput: {
    flex: 1,
    marginLeft: 10,
    fontSize: 15,
    color: Colors.light.text,
  },
  filterButton: {
    width: 48,
    height: 48,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  filterButtonActive: {
    backgroundColor: Colors.light.tint,
    borderColor: Colors.light.tint,
  },
  // Select All Row
  selectAllRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  selectAllButton: {
    padding: 8,
  },
  selectAllText: {
    color: '#0891B2',
    fontWeight: '600',
    fontSize: 14,
  },
  // Panels list
  listContent: {
    paddingTop: 0,
  },
  panelsContainer: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 100,
  },
  fabContainer: {
    position: 'absolute',
    bottom: 24,
    left: 20,
    right: 20,
    alignItems: 'center',
  },
  fabButton: {
    flexDirection: 'row',
    backgroundColor: '#0891B2',
    paddingVertical: 16,
    paddingHorizontal: 24,
    borderRadius: 30,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 3.84,
    elevation: 5,
  },
  fabText: {
    color: 'white',
    fontSize: 16,
    fontWeight: 'bold',
  },
  fabIcon: {
    marginLeft: 8,
  },
  // Filter chip styles for panel type (additional filters slot)
  filterLabel: {
    fontSize: 16,
    fontWeight: '500',
    color: '#374151',
    marginBottom: 12,
    marginTop: 8,
  },
  filterOptions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 8,
  },
  filterOptionChip: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: '#F3F4F6',
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  activeFilterOptionChip: {
    backgroundColor: '#0891B2',
    borderColor: '#0891B2',
  },
  filterOptionText: {
    fontSize: 14,
    color: '#4B5563',
  },
  activeFilterOptionText: {
    color: 'white',
  },
  pressed: {
    opacity: 0.84,
  },
});
