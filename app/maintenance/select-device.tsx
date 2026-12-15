import { useMirrorRevision } from '@/services/sync-notifications';
import { useUserRole } from '@/hooks/use-user-role';
import { GemaPropertyAccess } from '@/components/gema-property-access';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  FlatList,
  View,
  StyleSheet,
  ActivityIndicator,
  Text,
  Alert,
  Pressable,
  TextInput,
  type ListRenderItem,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { memo, useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import MaintenanceCard from '@/components/maintenance-card';
import type {
  EquipamentoResponse,
  SistemaChecklistResponse,
} from '@/types/api';
// import { useEquipamentosByPropertyQuery } from '@/hooks/use-equipments-by-property-query';
import { DatabaseService } from '@/services/database';
import { syncService } from '@/services/sync';

interface BuildingParam {
  id: string;
  name: string;
  address?: string;
  image_url?: string;
}

function getSingleParam(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function normalizeSearch(val: string) {
  return val
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function parseJsonParam<T>(value: string | string[] | undefined): T | null {
  const rawValue = getSingleParam(value);
  if (typeof rawValue !== 'string') return null;

  try {
    return JSON.parse(rawValue) as T;
  } catch {
    return null;
  }
}

const log = (...args: unknown[]) => {
  if (__DEV__) {
    console.log(...args);
  }
};

function getIconForEquipamento(abreviatura: string) {
  const iconMap: Record<string, keyof typeof Ionicons.glyphMap> = {
    TBELEC: 'stats-chart-outline',
    LUZ: 'flashlight-outline',
    PT: 'construct-outline',
    PAT: 'filter-outline',
    ASC: 'arrow-up-outline',
    CHAG: 'water-outline',
    CHAI: 'snow-outline',
    TOE: 'sync-circle-outline',
  };
  return iconMap[abreviatura] || 'cube-outline';
}

interface ChecklistSystemCardProps {
  item: SistemaChecklistResponse;
  isExpanded: boolean;
  onToggle: (systemId: string) => void;
  onPressEquipamento: (equipamento: EquipamentoResponse) => void;
  onSchedulePress: (equipamento: EquipamentoResponse) => void;
}

const ChecklistSystemCard = memo(function ChecklistSystemCard({
  item,
  isExpanded,
  onToggle,
  onPressEquipamento,
  onSchedulePress,
}: ChecklistSystemCardProps) {
  const handleToggle = useCallback(() => {
    onToggle(item.id);
  }, [item.id, onToggle]);

  return (
    <View style={[styles.systemCard, isExpanded && styles.systemCardExpanded]}>
      <Pressable
        style={({ pressed }) => [
          styles.systemHeader,
          isExpanded && styles.systemHeaderExpanded,
          pressed && styles.checklistCardPressed,
        ]}
        onPress={handleToggle}
        accessibilityRole="button"
        accessibilityLabel={`Abrir sistema ${item.nombre}`}
        accessibilityHint="Despliega los equipamientos del sistema">
        <View
          style={[
            styles.systemIconWrap,
            isExpanded && styles.systemIconWrapExpanded,
          ]}>
          <Ionicons
            name="layers-outline"
            size={20}
            color={isExpanded ? '#0891B2' : '#64748B'}
          />
        </View>
        <View style={styles.systemHeaderBody}>
          <Text
            style={[
              styles.systemTitle,
              isExpanded && styles.systemTitleExpanded,
            ]}>
            {item.nombre}
          </Text>
          <Text style={styles.systemSubtitle}>
            {item.equipamentos.length}{' '}
            {item.equipamentos.length === 1 ? 'tipo' : 'tipos'} ·{' '}
            {item.equipos_count}{' '}
            {item.equipos_count === 1 ? 'equipo activo' : 'equipos activos'}
          </Text>
        </View>
        <View
          style={[
            styles.systemChevronWrap,
            isExpanded && styles.systemChevronWrapExpanded,
          ]}>
          <Ionicons
            name={isExpanded ? 'chevron-up' : 'chevron-down'}
            size={18}
            color={isExpanded ? '#0891B2' : '#94A3B8'}
          />
        </View>
      </Pressable>

      {isExpanded ? (
        <View style={styles.equipmentPanel}>
          {item.equipamentos.map(equipamento => (
            <ChecklistEquipamentoRow
              key={equipamento.id}
              item={equipamento}
              onPress={onPressEquipamento}
              onSchedulePress={onSchedulePress}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
});

interface ChecklistEquipamentoRowProps {
  item: EquipamentoResponse;
  onPress: (equipamento: EquipamentoResponse) => void;
  onSchedulePress: (equipamento: EquipamentoResponse) => void;
}

const ChecklistEquipamentoRow = memo(function ChecklistEquipamentoRow({
  item,
  onPress,
  onSchedulePress,
}: ChecklistEquipamentoRowProps) {
  const handlePress = useCallback(() => {
    onPress(item);
  }, [item, onPress]);

  const { canScheduleChecklists } = useUserRole();
  const [showSchedules, setShowSchedules] = useState(false);
  const targets = item.scheduleTargets ?? [];
  const grouped = targets.some(target => target.id !== item.id);
  const frequencies = new Set(
    targets.map(target => target.frecuencia).filter(Boolean),
  );
  const frequency =
    frequencies.size > 1
      ? 'Por componente'
      : (
          Array.from(frequencies)[0] ||
          item.frecuencia ||
          'MENSUAL'
        ).toUpperCase();

  return (
    <View>
      <Pressable
        style={({ pressed }) => [
          styles.equipmentRow,
          pressed && styles.checklistCardPressed,
        ]}
        onPress={handlePress}
        accessibilityRole="button"
        accessibilityLabel={`Abrir checklist de ${item.nombre}`}>
        <View style={styles.equipmentIconWrap}>
          <Ionicons
            name={
              item.nombre === 'Split'
                ? 'snow-outline'
                : getIconForEquipamento(item.abreviatura)
            }
            size={20}
            color="#0F766E"
          />
        </View>
        <View style={styles.equipmentRowBody}>
          <Text style={styles.equipmentRowTitle}>{item.nombre}</Text>
          <Text style={styles.equipmentRowSubtitle}>
            {frequency} · {item.equipos_count ?? 0}{' '}
            {item.equipos_count === 1 ? 'equipo' : 'equipos'}
          </Text>
        </View>
        <View style={styles.checklistActions}>
          {canScheduleChecklists ? (
            <Pressable
              style={styles.scheduleButton}
              onPress={event => {
                event.stopPropagation();
                if (grouped) setShowSchedules(open => !open);
                else onSchedulePress(item);
              }}
              accessibilityState={
                grouped ? { expanded: showSchedules } : undefined
              }
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={`Programar checklist de tipo ${item.nombre}`}>
              <Ionicons name="calendar-outline" size={18} color="#0891B2" />
            </Pressable>
          ) : null}
          <Ionicons name="chevron-forward" size={20} color="#94A3B8" />
        </View>
      </Pressable>
      {canScheduleChecklists && grouped && showSchedules && (
        <View style={styles.scheduleOptions}>
          <Text style={styles.scheduleLabel}>Programar checklist</Text>
          {targets.map(target => (
            <Pressable
              key={target.id}
              accessibilityRole="button"
              accessibilityLabel={`Programar ${item.nombre} · ${target.nombre}`}
              onPress={() => {
                setShowSchedules(false);
                onSchedulePress({
                  ...item,
                  id: target.id,
                  nombre: `${item.nombre} · ${target.nombre}`,
                });
              }}
              style={({ pressed }) => [
                styles.scheduleOption,
                pressed && styles.checklistCardPressed,
              ]}>
              <Text style={styles.scheduleName}>{target.nombre}</Text>
              <Ionicons name="chevron-forward" size={16} color="#0E7490" />
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
});

export default function SelectDeviceScreen() {
  const params = useLocalSearchParams<{ buildingId?: string; type?: string }>();
  const { canUseChecklists, canScheduleMaintenance, canExecuteMaintenance } =
    useUserRole();
  const enabled =
    params.type === 'checklist'
      ? canUseChecklists
      : canScheduleMaintenance || canExecuteMaintenance;

  return (
    <GemaPropertyAccess enabled={enabled} propertyId={params.buildingId}>
      <SelectDeviceContent />
    </GemaPropertyAccess>
  );
}

function SelectDeviceContent() {
  const mirrorRevision = useMirrorRevision();
  const { canScheduleChecklists, isTechnician } = useUserRole();
  const router = useRouter();
  const params = useLocalSearchParams();
  const flowType = params.type as string | undefined;
  const [building, setBuilding] = useState<BuildingParam | null>(null);
  const [paramsResolved, setParamsResolved] = useState(false);
  const lastLoggedBuildingIdRef = useRef<string | null>(null);

  useEffect(() => {
    const buildingId = getSingleParam(params.buildingId);
    const buildingName = getSingleParam(params.buildingName);
    const buildingAddress = getSingleParam(params.buildingAddress);
    const buildingImageUrl = getSingleParam(params.buildingImageUrl);

    if (buildingId && buildingName) {
      const parsedBuilding: BuildingParam = {
        id: buildingId,
        name: buildingName,
        address: buildingAddress,
        image_url: buildingImageUrl,
      };
      setBuilding(parsedBuilding);
      if (lastLoggedBuildingIdRef.current !== parsedBuilding.id) {
        log('SelectDevice: Building ID:', parsedBuilding.id);
        lastLoggedBuildingIdRef.current = parsedBuilding.id;
      }
      setParamsResolved(true);
      return;
    }

    const legacyBuilding = parseJsonParam<BuildingParam>(params.building);
    if (legacyBuilding) {
      setBuilding(legacyBuilding);
      if (lastLoggedBuildingIdRef.current !== legacyBuilding.id) {
        log('SelectDevice: Parsed legacy building ID:', legacyBuilding.id);
        lastLoggedBuildingIdRef.current = legacyBuilding.id;
      }
      setParamsResolved(true);
      return;
    }

    setBuilding(null);
    lastLoggedBuildingIdRef.current = null;
    setParamsResolved(true);
  }, [
    params.building,
    params.buildingAddress,
    params.buildingId,
    params.buildingImageUrl,
    params.buildingName,
  ]);

  const [equipamentos, setEquipamentos] = useState<EquipamentoResponse[]>([]);
  const [checklistSystems, setChecklistSystems] = useState<
    SistemaChecklistResponse[]
  >([]);
  const [expandedSystemId, setExpandedSystemId] = useState<string | null>(null);
  const [searchText, setSearchText] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hasLoadedLocalDataRef = useRef(false);

  const filteredChecklistSystems = useMemo(() => {
    if (!checklistSystems) return [];
    const q = normalizeSearch(searchText);
    if (!q) return checklistSystems;

    return checklistSystems
      .map(system => {
        const systemNombreMatches = normalizeSearch(system.nombre).includes(q);
        const filteredEquipamentos = system.equipamentos.filter(
          eq =>
            normalizeSearch(eq.nombre).includes(q) ||
            normalizeSearch(eq.abreviatura).includes(q) ||
            (eq.nombre === 'Split' && q === 'splits') ||
            eq.scheduleTargets?.some(
              target =>
                target.id !== eq.id &&
                normalizeSearch(target.nombre).includes(q),
            ),
        );

        if (systemNombreMatches || filteredEquipamentos.length > 0) {
          const equipmentsToUse =
            filteredEquipamentos.length > 0
              ? filteredEquipamentos
              : system.equipamentos;

          const sumEquipos = equipmentsToUse.reduce(
            (acc, eq) => acc + (eq.equipos_count ?? 0),
            0,
          );

          return {
            ...system,
            equipamentos: equipmentsToUse,
            equipos_count: sumEquipos,
          };
        }
        return null;
      })
      .filter((sys): sys is SistemaChecklistResponse => sys !== null);
  }, [checklistSystems, searchText]);

  const filteredEquipamentos = useMemo(() => {
    if (!equipamentos) return [];
    const q = normalizeSearch(searchText);
    if (!q) return equipamentos;

    return equipamentos.filter(
      eq =>
        normalizeSearch(eq.nombre).includes(q) ||
        normalizeSearch(eq.abreviatura).includes(q),
    );
  }, [equipamentos, searchText]);

  const loadData = useCallback(async () => {
    if (!building?.id) {
      setIsLoading(false);
      return;
    }
    setIsLoading(!hasLoadedLocalDataRef.current);
    setError(null);

    try {
      if (flowType === 'checklist') {
        const systems = await DatabaseService.getChecklistSystemsByProperty(
          building.id,
          isTechnician,
        );
        setChecklistSystems(systems as SistemaChecklistResponse[]);
        setEquipamentos([]);
        // Do not auto-expand the first system card by default
        setExpandedSystemId(current => current ?? null);
        hasLoadedLocalDataRef.current = true;
      } else {
        const data = await DatabaseService.getEquipamentosByProperty(
          building.id,
        );
        setEquipamentos(data as EquipamentoResponse[]);
        setChecklistSystems([]);
        setExpandedSystemId(null);
        hasLoadedLocalDataRef.current = true;
      }
    } catch (err) {
      console.error('Error loading equipments:', err);
      setError('Error al cargar equipamientos locales');
    }

    setIsLoading(false);
  }, [building, flowType, isTechnician]);

  useEffect(() => {
    if (!paramsResolved) return;

    if (building?.id) {
      loadData();
      return;
    }

    setEquipamentos([]);
    setChecklistSystems([]);
    setExpandedSystemId(null);
    setError('No se pudo identificar el inmueble seleccionado.');
    setIsLoading(false);
  }, [building?.id, loadData, paramsResolved, mirrorRevision]);

  const onRefresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      // 1. Trigger Sync
      await syncService.syncNow();
      // 2. Reload local data
      await loadData();
    } catch (e) {
      Alert.alert(
        'Error',
        'No se pudo actualizar la lista. Vuelve a intentarlo.',
      );
      console.error(e);
    }

    setIsRefreshing(false);
  }, [loadData]);

  const handleEquipamentoPress = useCallback(
    (equipamento: EquipamentoResponse) => {
      log('Selected equipamento:', equipamento);
      log('Building:', building);

      if (flowType === 'checklist') {
        router.push({
          pathname: '/checklist',
          params: {
            buildingId: building?.id ?? '',
            buildingName: building?.name ?? '',
            buildingAddress: building?.address ?? '',
            buildingImageUrl: building?.image_url ?? '',
            equipamentoId: equipamento.id,
            equipamentoNombre: equipamento.nombre,
            equipamentoFrecuencia: equipamento.frecuencia ?? 'MENSUAL',
            equipamentoAbreviatura: equipamento.abreviatura,
          },
        });
        return;
      }

      // Route based on equipment abbreviation from DB
      switch (equipamento.abreviatura) {
        case 'TBELEC':
          // Tablero electrico
          router.push({
            pathname: '/maintenance/electrical-panels',
            params: {
              buildingId: building?.id ?? '',
              buildingName: building?.name ?? '',
              buildingAddress: building?.address ?? '',
              buildingImageUrl: building?.image_url ?? '',
              equipamentoId: equipamento.id,
              equipamentoNombre: equipamento.nombre,
              equipamentoFrecuencia: equipamento.frecuencia ?? 'MENSUAL',
              equipamentoAbreviatura: equipamento.abreviatura,
            },
          });
          break;
        case 'LUZ':
          // Luces de Emergencia
          router.push({
            pathname: '/maintenance/emergency-lights',
            params: {
              buildingId: building?.id ?? '',
              buildingName: building?.name ?? '',
              buildingAddress: building?.address ?? '',
              buildingImageUrl: building?.image_url ?? '',
              equipamentoId: equipamento.id,
              equipamentoNombre: equipamento.nombre,
              equipamentoFrecuencia: equipamento.frecuencia ?? 'MENSUAL',
              equipamentoAbreviatura: equipamento.abreviatura,
            },
          });
          break;
        case 'PAT':
          // Pozo a Tierra
          router.push({
            pathname: '/maintenance/grounding-wells',
            params: {
              buildingId: building?.id ?? '',
              buildingName: building?.name ?? '',
              buildingAddress: building?.address ?? '',
              buildingImageUrl: building?.image_url ?? '',
              equipamentoId: equipamento.id,
              equipamentoNombre: equipamento.nombre,
              equipamentoFrecuencia: equipamento.frecuencia ?? 'MENSUAL',
              equipamentoAbreviatura: equipamento.abreviatura,
            },
          });
          break;
        default:
          // Fallback for other equipment types
          log('No route configured for:', equipamento.abreviatura);
          break;
      }
    },
    [building, flowType, router],
  );

  const handleChecklistSchedulePress = useCallback(
    (equipamento: EquipamentoResponse) => {
      router.push({
        pathname: '/checklist/schedule',
        params: {
          buildingId: building?.id ?? '',
          buildingName: building?.name ?? '',
          equipamentoId: equipamento.id,
          equipamentoNombre: equipamento.nombre,
        },
      });
    },
    [building?.id, building?.name, router],
  );

  const handleToggleSystem = useCallback((systemId: string) => {
    setExpandedSystemId(current => (current === systemId ? null : systemId));
  }, []);

  const renderChecklistSystemItem = useCallback<
    ListRenderItem<SistemaChecklistResponse>
  >(
    ({ item }) => (
      <ChecklistSystemCard
        item={item}
        isExpanded={
          searchText.trim().length > 0 ? true : expandedSystemId === item.id
        }
        onToggle={handleToggleSystem}
        onPressEquipamento={handleEquipamentoPress}
        onSchedulePress={handleChecklistSchedulePress}
      />
    ),
    [
      expandedSystemId,
      handleChecklistSchedulePress,
      handleEquipamentoPress,
      handleToggleSystem,
      searchText,
    ],
  );

  const renderEquipamentoItem = useCallback<
    ListRenderItem<EquipamentoResponse>
  >(
    ({ item }) => {
      if (flowType === 'checklist') {
        return (
          <Pressable
            style={({ pressed }) => [
              styles.checklistCard,
              pressed && styles.checklistCardPressed,
            ]}
            onPress={() => handleEquipamentoPress(item)}
            accessibilityRole="button"
            accessibilityLabel={`Abrir checklist de ${item.nombre}`}
            accessibilityHint="Navega a la lista de equipos para registrar checklist">
            <View style={styles.checklistCardContent}>
              <View style={styles.checklistIconWrap}>
                <Ionicons
                  name={getIconForEquipamento(item.abreviatura)}
                  size={22}
                  color="#06B6D4"
                />
              </View>
              <Text style={styles.checklistCardTitle}>{item.nombre}</Text>
            </View>

            <View style={styles.checklistActions}>
              {canScheduleChecklists ? (
                <Pressable
                  onPress={event => {
                    event.stopPropagation();
                    handleChecklistSchedulePress(item);
                  }}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={`Programar checklist de tipo ${item.nombre}`}>
                  <Ionicons name="calendar-outline" size={20} color="#0891B2" />
                </Pressable>
              ) : null}
              <Ionicons name="chevron-forward" size={20} color="#9CA3AF" />
            </View>
          </Pressable>
        );
      }

      return (
        <MaintenanceCard
          icon={getIconForEquipamento(item.abreviatura)}
          title={item.nombre}
          onPress={() => handleEquipamentoPress(item)}
          accessibilityLabel={`Abrir mantenimiento de ${item.nombre}`}
          accessibilityHint="Navega al flujo de mantenimiento del equipo"
        />
      );
    },
    [
      flowType,
      canScheduleChecklists,
      handleChecklistSchedulePress,
      handleEquipamentoPress,
    ],
  );

  return (
    <SafeAreaView style={styles.container} edges={['bottom']}>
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
          <View style={styles.headerPlaceholder}>
            <Ionicons name="business" size={40} color="rgba(255,255,255,0.3)" />
          </View>
        )}
        <View style={styles.headerOverlay} />
        <SafeAreaView edges={['top']} style={styles.headerContent}>
          <Pressable
            style={({ pressed }) => [
              styles.backButton,
              pressed && styles.pressed,
            ]}
            onPress={() => router.back()}
            accessibilityRole="button"
            accessibilityLabel="Regresar"
            accessibilityHint="Vuelve a la pantalla anterior">
            <Ionicons name="chevron-back" size={24} color="#fff" />
          </Pressable>
          <View style={styles.headerTitleContainer}>
            <Text
              style={styles.headerTitle}
              numberOfLines={2}
              ellipsizeMode="tail">
              {building?.name || 'Seleccionar Equipo'}
            </Text>
            {building?.address && (
              <Text
                style={styles.headerSubtitle}
                numberOfLines={2}
                ellipsizeMode="tail">
                {building.address}
              </Text>
            )}
          </View>
        </SafeAreaView>
      </View>

      {/* Search */}
      {!isLoading &&
        ((flowType === 'checklist' &&
          checklistSystems &&
          checklistSystems.length > 0) ||
          (flowType !== 'checklist' &&
            equipamentos &&
            equipamentos.length > 0)) && (
          <View
            style={[
              styles.searchWrap,
              flowType !== 'checklist' && {
                marginHorizontal: 24,
                marginTop: 20,
              },
            ]}>
            <Ionicons name="search-outline" size={16} color="#94A3B8" />
            <TextInput
              style={styles.searchInput}
              placeholder="Buscar por nombre..."
              placeholderTextColor="#94A3B8"
              value={searchText}
              onChangeText={setSearchText}
              autoCapitalize="none"
              autoCorrect={false}
            />
            {searchText.length > 0 && (
              <Pressable onPress={() => setSearchText('')} hitSlop={8}>
                <Ionicons name="close-circle" size={16} color="#94A3B8" />
              </Pressable>
            )}
          </View>
        )}

      {isLoading &&
      !isRefreshing &&
      equipamentos.length === 0 &&
      checklistSystems.length === 0 ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color="#007AFF" />
          <Text style={styles.loadingText}>Cargando…</Text>
        </View>
      ) : error ? (
        <View style={styles.centerContainer}>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : flowType === 'checklist' ? (
        <FlatList
          data={filteredChecklistSystems}
          keyExtractor={item => String(item.id)}
          renderItem={renderChecklistSystemItem}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[
            styles.listWrapper,
            styles.checklistListWrapper,
            (!filteredChecklistSystems ||
              filteredChecklistSystems.length === 0) &&
              styles.listWrapperEmpty,
          ]}
          refreshing={isRefreshing}
          onRefresh={onRefresh}
          ListEmptyComponent={
            <View style={styles.centerContainer}>
              <Text style={styles.emptyText}>
                {searchText
                  ? `Sin resultados para "${searchText}"`
                  : 'No hay sistemas con equipos activos para este inmueble.'}
              </Text>
            </View>
          }
        />
      ) : (
        <FlatList
          data={filteredEquipamentos}
          keyExtractor={item => String(item.id)}
          renderItem={renderEquipamentoItem}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[
            styles.listWrapper,
            (!filteredEquipamentos || filteredEquipamentos.length === 0) &&
              styles.listWrapperEmpty,
          ]}
          refreshing={isRefreshing}
          onRefresh={onRefresh}
          ListEmptyComponent={
            <View style={styles.centerContainer}>
              <Text style={styles.emptyText}>
                {searchText
                  ? `Sin resultados para "${searchText}"`
                  : 'No hay equipamientos disponibles para este inmueble.'}
              </Text>
            </View>
          }
        />
      )}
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
    minHeight: 180,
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
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  headerContent: {
    ...StyleSheet.absoluteFill,
    paddingHorizontal: 16,
    paddingBottom: 20,
    justifyContent: 'flex-end',
  },
  backButton: {
    position: 'absolute',
    top: 50,
    left: 16,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(0,0,0,0.3)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 2,
  },
  headerTitleContainer: {
    marginTop: 'auto',
    paddingLeft: 56,
    paddingRight: 4,
    paddingBottom: 8,
  },
  headerTitle: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#FFFFFF',
    textShadowColor: 'rgba(0, 0, 0, 0.5)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  headerSubtitle: {
    fontSize: 14,
    color: 'rgba(255,255,255,0.85)',
    marginTop: 4,
    textShadowColor: 'rgba(0, 0, 0, 0.5)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
  },
  // Content styles
  listWrapper: {
    paddingHorizontal: 24,
    paddingTop: 20,
    paddingBottom: 24,
  },
  checklistListWrapper: {
    paddingHorizontal: 18,
    paddingTop: 14,
    gap: 12,
  },
  listWrapperEmpty: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  centerContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
  },
  loadingText: {
    marginTop: 12,
    fontSize: 16,
    color: '#6B7280',
  },
  errorText: {
    fontSize: 16,
    color: '#EF4444',
    textAlign: 'center',
  },
  emptyText: {
    fontSize: 16,
    color: '#6B7280',
    textAlign: 'center',
  },
  pressed: {
    opacity: 0.84,
  },
  systemCard: {
    borderRadius: 16,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 2,
  },
  systemCardExpanded: {
    borderColor: '#0891B2',
    borderWidth: 1,
    shadowOpacity: 0.08,
    shadowRadius: 10,
    elevation: 3,
  },
  systemHeader: {
    minHeight: 68,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#FFFFFF',
  },
  systemHeaderExpanded: {
    backgroundColor: '#FAFAF9',
  },
  systemTitleExpanded: {
    color: '#0891B2',
  },
  systemIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#F1F5F9',
  },
  systemIconWrapExpanded: {
    backgroundColor: '#ECFEFF',
    borderColor: '#CFFAFE',
  },
  systemHeaderBody: {
    flex: 1,
  },
  systemTitle: {
    fontSize: 15,
    color: '#0F172A',
    fontWeight: '700',
  },
  systemSubtitle: {
    marginTop: 2,
    fontSize: 12,
    color: '#64748B',
    fontWeight: '500',
  },
  systemChevronWrap: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  systemChevronWrapExpanded: {
    backgroundColor: '#ECFEFF',
  },
  equipmentPanel: {
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    backgroundColor: '#F8FAFC',
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
    borderLeftWidth: 2.5,
    borderLeftColor: '#0891B2',
  },
  equipmentRow: {
    minHeight: 58,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 12,
    paddingVertical: 9,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  equipmentIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 13,
    backgroundColor: '#CCFBF1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  equipmentRowBody: {
    flex: 1,
  },
  equipmentRowTitle: {
    fontSize: 14,
    color: '#0F172A',
    fontWeight: '800',
  },
  equipmentRowSubtitle: {
    marginTop: 3,
    fontSize: 12,
    color: '#64748B',
    fontWeight: '600',
  },
  scheduleOptions: {
    marginTop: 4,
    marginLeft: 18,
    borderLeftWidth: 2,
    borderLeftColor: '#A5F3FC',
    paddingLeft: 12,
    paddingTop: 6,
  },
  scheduleLabel: { fontSize: 12, fontWeight: '600', color: '#64748B' },
  scheduleOption: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    paddingRight: 12,
  },
  scheduleName: { flex: 1, fontWeight: '600', color: '#0E7490' },
  scheduleButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#E0F2FE',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checklistCard: {
    minHeight: 60,
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    marginBottom: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    shadowColor: '#171a1f',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.08,
    shadowRadius: 2,
    elevation: 2,
    gap: 10,
  },
  checklistCardPressed: {
    opacity: 0.75,
  },
  checklistCardContent: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  checklistIconWrap: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
  },
  checklistCardTitle: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '500',
    color: '#1F2937',
    flex: 1,
  },
  checklistActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 18,
    marginTop: 14,
    marginBottom: 2,
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: '#0F172A',
    paddingVertical: 0,
  },
});
