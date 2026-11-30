import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
  Image,
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams } from 'expo-router';
import { Ionicons, MaterialIcons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { DatabaseService } from '@/services/database';
import MaintenanceHeader from '@/components/maintenance-header';
import { ProviderFindingForm } from '@/components/maintenance/provider-finding-form';
import { useAuth } from '@/contexts/AuthContext';
import { useUserRole } from '@/hooks/use-user-role';

export default function MaintenanceResponseDetailScreen() {
  const { maintenanceId } = useLocalSearchParams<{ maintenanceId: string }>();
  const { user } = useAuth();
  const { role } = useUserRole();

  const {
    data: responseData,
    isLoading,
    refetch,
    isRefetching,
  } = useQuery({
    queryKey: ['maintenance-response', maintenanceId],
    queryFn: async () => {
      if (!maintenanceId) return null;

      const { data, error } = await supabase
        .from('maintenance_response')
        .select(
          `
          id,
          id_mantenimiento,
          user_created,
          detail_maintenance,
          date_created,
          users:user_created (
            first_name,
            last_name,
            email
          )
        `,
        )
        .eq('id_mantenimiento', maintenanceId)
        .order('date_created', { ascending: false })
        .limit(1);

      if (!error && data && data.length > 0) {
        const row = data[0] as any;

        return {
          ...row,
          created: row.date_created,
          users: row.user ?? null,
        };
      }

      const localMaintenance =
        (await DatabaseService.getLatestOfflineMaintenanceByMaintenanceId(
          maintenanceId,
        )) as any;

      if (localMaintenance) {
        const detailMaintenance = (() => {
          try {
            return localMaintenance.detail_maintenance
              ? JSON.parse(localMaintenance.detail_maintenance)
              : {};
          } catch {
            return {};
          }
        })();

        return {
          id: `local-maint-${localMaintenance.local_id}`,
          id_mantenimiento: localMaintenance.id_mantenimiento,
          user_created: localMaintenance.user_created,
          detail_maintenance: detailMaintenance,
          created: localMaintenance.created_at,
          users: null,
        };
      }

      const localGrounding =
        (await DatabaseService.getLatestOfflineGroundingWellChecklistByMaintenanceId(
          maintenanceId,
        )) as any;

      let fallbackGrounding = localGrounding;

      if (!fallbackGrounding) {
        const localScheduled =
          (await DatabaseService.getLocalScheduledMaintenanceById(
            maintenanceId,
          )) as { id_equipo?: string } | null;

        if (localScheduled?.id_equipo) {
          fallbackGrounding =
            (await DatabaseService.getLatestOfflineGroundingWellChecklistByPanelId(
              localScheduled.id_equipo,
            )) as any;
        }
      }

      if (fallbackGrounding) {
        const detailMaintenance = (() => {
          try {
            return fallbackGrounding.checklist_data
              ? JSON.parse(fallbackGrounding.checklist_data)
              : {};
          } catch {
            return {};
          }
        })();

        const photos =
          (await DatabaseService.getGroundingWellChecklistPhotosByLocalId(
            fallbackGrounding.local_id,
          )) as {
            item_key: string;
            local_uri: string | null;
            remote_url: string | null;
          }[];

        const photoByItem = photos.reduce<Record<string, string>>(
          (acc, photo) => {
            const uri = photo.remote_url || photo.local_uri;
            if (uri) acc[photo.item_key] = uri;
            return acc;
          },
          {},
        );

        const directPhotoFieldMap: Record<string, string> = {
          preMeasurement: 'preMeasurementPhoto',
          greaseApplication: 'greaseApplicationPhoto',
          thorGel: 'thorGelPhoto',
          postMeasurement: 'postMeasurementPhoto',
          lidStatus: 'lidStatusPhoto',
        };

        Object.entries(directPhotoFieldMap).forEach(
          ([itemKey, detailField]) => {
            if (photoByItem[itemKey]) {
              detailMaintenance[detailField] = photoByItem[itemKey];
            }
          },
        );

        ['hasSignage', 'connectorsOk', 'hasAccess'].forEach(key => {
          if (photoByItem[key]) {
            detailMaintenance[key] = {
              ...(detailMaintenance[key] || {}),
              photo: photoByItem[key],
            };
          }
        });

        return {
          id: `local-gw-${fallbackGrounding.local_id}`,
          id_mantenimiento: fallbackGrounding.maintenance_id,
          user_created: fallbackGrounding.user_created,
          detail_maintenance: {
            type: 'grounding_well_checklist',
            ...detailMaintenance,
          },
          created: fallbackGrounding.created_at,
          users: null,
        };
      }

      return null;
    },
    enabled: !!maintenanceId,
  });

  if (isLoading) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <MaintenanceHeader
          title="Detalle de Mantenimiento"
          iconName="assignment"
        />
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#06B6D4" />
          <Text style={styles.loadingText}>Cargando detalles...</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (!responseData) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <MaintenanceHeader
          title="Detalle de Mantenimiento"
          iconName="assignment"
        />
        <View style={styles.loadingContainer}>
          <Ionicons name="document-outline" size={64} color="#9CA3AF" />
          <Text style={styles.emptyText}>
            No se encontró el registro de mantenimiento
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  const detail = responseData.detail_maintenance || {};
  const userData = (responseData as any).users;
  const createdAt = (responseData as any).created;
  const isGroundingWellChecklist =
    detail?.type === 'grounding_well_checklist' ||
    ('preMeasurement' in detail && 'postMeasurement' in detail);
  const isReprogrammedGroundingWell =
    detail?.executionStatus === 'reprogrammed';

  const renderImageOrPlaceholder = (uri?: string | null, style?: any) => {
    const isMissing =
      !uri || uri === 'file_not_found' || uri.includes('file_not_found');
    if (isMissing) {
      return (
        <View
          style={[
            style,
            {
              backgroundColor: '#F3F4F6',
              justifyContent: 'center',
              alignItems: 'center',
              borderWidth: 1,
              borderColor: '#E5E7EB',
              borderRadius: 8,
            },
          ]}>
          <Ionicons name="image-outline" size={20} color="#9CA3AF" />
          <Text
            style={{
              fontSize: 9,
              color: '#6B7280',
              textAlign: 'center',
              marginTop: 2,
              paddingHorizontal: 4,
            }}>
            No disponible
          </Text>
        </View>
      );
    }
    return <Image source={{ uri }} style={style} />;
  };

  const renderPhotoGrid = (photos: any[], title: string) => {
    if (!photos || photos.length === 0) {
      return (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>{title}</Text>
          <Text style={styles.emptyText}>Sin fotos</Text>
        </View>
      );
    }

    return (
      <View style={styles.card}>
        <Text style={styles.cardTitle}>
          {title} ({photos.length})
        </Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View style={styles.photoRow}>
            {photos.map((photo: any, index: number) => {
              const uri = photo.url || photo.uri;
              return (
                <View key={photo.id || index}>
                  {renderImageOrPlaceholder(uri, styles.photo)}
                </View>
              );
            })}
          </View>
        </ScrollView>
      </View>
    );
  };

  const renderChecklistItem = (key: string, value: boolean) => {
    const isOk = value === true;
    const label = key.replace(/_/g, ' ').toUpperCase();
    const measurements = detail.measurements?.[key];
    const observation = detail.itemObservations?.[key];

    return (
      <View
        key={key}
        style={[styles.checklistItem, !isOk && styles.checklistItemIssue]}>
        <View style={styles.checklistHeader}>
          <Text style={styles.checklistLabel}>{label}</Text>
          <View
            style={[
              styles.statusBadge,
              isOk ? styles.statusOk : styles.statusIssue,
            ]}>
            <Text style={styles.statusBadgeText}>{isOk ? 'OK' : 'OBS'}</Text>
          </View>
        </View>

        {measurements && (
          <View style={styles.measurementsRow}>
            {measurements.voltage && (
              <View style={styles.measurementChip}>
                <Ionicons name="flash" size={14} color="#F59E0B" />
                <Text style={styles.measurementText}>
                  {measurements.voltage} V
                </Text>
              </View>
            )}
            {measurements.amperage && (
              <View style={styles.measurementChip}>
                <MaterialIcons name="electric-bolt" size={14} color="#3B82F6" />
                <Text style={styles.measurementText}>
                  {measurements.amperage} A
                </Text>
              </View>
            )}
          </View>
        )}

        {!isOk && observation && (
          <View style={styles.observationBox}>
            <Text style={styles.observationLabel}>Observación:</Text>
            <Text style={styles.observationText}>
              {observation.note || 'Sin nota'}
            </Text>
            {observation.photoUrl &&
              renderImageOrPlaceholder(
                observation.photoUrl,
                styles.observationPhoto,
              )}
          </View>
        )}
      </View>
    );
  };

  const renderSinglePhoto = (title: string, uri?: string | null) => {
    if (!uri) {
      return (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>{title}</Text>
          <Text style={styles.emptyText}>Sin foto</Text>
        </View>
      );
    }

    return (
      <View style={styles.card}>
        <Text style={styles.cardTitle}>{title}</Text>
        {renderImageOrPlaceholder(uri, styles.groundingPhoto)}
      </View>
    );
  };

  const renderGroundingBooleanItem = (
    label: string,
    item: { value?: boolean; observation?: string; photo?: string | null },
  ) => {
    const isOk = item?.value !== false;

    return (
      <View style={styles.checklistItem}>
        <View style={styles.checklistHeader}>
          <Text style={styles.checklistLabel}>{label}</Text>
          <View
            style={[
              styles.statusBadge,
              isOk ? styles.statusOk : styles.statusIssue,
            ]}>
            <Text style={styles.statusBadgeText}>{isOk ? 'SI' : 'NO'}</Text>
          </View>
        </View>

        {!isOk && !!item?.observation && (
          <Text style={styles.groundingFieldValue}>{item.observation}</Text>
        )}

        {!isOk &&
          !!item?.photo &&
          renderImageOrPlaceholder(item.photo, styles.observationPhoto)}
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <MaintenanceHeader
        title="Detalle de Mantenimiento"
        iconName="assignment"
      />

      <ScrollView
        style={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={isRefetching}
            onRefresh={() => {
              void refetch();
            }}
          />
        }>
        {/* Meta Info */}
        <View style={styles.card}>
          <View style={styles.metaRow}>
            <Ionicons name="person" size={18} color="#06B6D4" />
            <Text style={styles.metaLabel}>Técnico:</Text>
            <Text style={styles.metaValue}>
              {userData
                ? `${userData?.first_name || ''} ${userData?.last_name || ''}`.trim() ||
                  'No especificado'
                : 'Registro local (pendiente de sincronizar)'}
            </Text>
          </View>
          <View style={styles.metaRow}>
            <Ionicons name="calendar" size={18} color="#06B6D4" />
            <Text style={styles.metaLabel}>Fecha:</Text>
            <Text style={styles.metaValue}>
              {detail.completedAt
                ? new Date(detail.completedAt).toLocaleString()
                : createdAt
                  ? new Date(createdAt).toLocaleString()
                  : 'Sin fecha'}
            </Text>
          </View>
        </View>

        {isGroundingWellChecklist ? (
          <>
            {isReprogrammedGroundingWell ? (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Estado de Ejecución</Text>
                <View style={styles.reprogramRow}>
                  <Text style={styles.reprogramLabel}>Resultado:</Text>
                  <Text style={styles.reprogramBadge}>REPROGRAMADO</Text>
                </View>
                <Text style={styles.reprogramLabel}>Comentario:</Text>
                <Text style={styles.generalObservation}>
                  {detail.reprogramComment ||
                    'Sin comentario registrado por el técnico.'}
                </Text>
              </View>
            ) : (
              <>
                <View style={styles.card}>
                  <Text style={styles.cardTitle}>Mediciones</Text>
                  <View style={styles.groundingFieldRow}>
                    <Text style={styles.groundingFieldLabel}>Antes:</Text>
                    <Text style={styles.groundingFieldValue}>
                      {detail.preMeasurement || '-'} Ω
                    </Text>
                  </View>
                  <View style={styles.groundingFieldRow}>
                    <Text style={styles.groundingFieldLabel}>Después:</Text>
                    <Text style={styles.groundingFieldValue}>
                      {detail.postMeasurement || '-'} Ω
                    </Text>
                  </View>
                  <View style={styles.groundingFieldRow}>
                    <Text style={styles.groundingFieldLabel}>Tipo:</Text>
                    <Text style={styles.groundingFieldValue}>
                      {detail.maintenanceType === 'conductive-cement'
                        ? 'Cemento Conductivo'
                        : detail.maintenanceType === 'conventional'
                          ? 'Convencional'
                          : '-'}
                    </Text>
                  </View>
                </View>

                {renderSinglePhoto(
                  'Foto Medición Pre-Mantenimiento',
                  detail.preMeasurementPhoto,
                )}
                {renderSinglePhoto(
                  'Foto Aplicación de Grasa',
                  detail.greaseApplicationPhoto,
                )}
                {detail.maintenanceType === 'conventional' &&
                  renderSinglePhoto(
                    'Foto Aplicación Thor Gel',
                    detail.thorGelPhoto,
                  )}
                {renderSinglePhoto(
                  'Foto Medición Post-Mantenimiento',
                  detail.postMeasurementPhoto,
                )}

                <View style={styles.card}>
                  <Text style={styles.cardTitle}>Estado de Tapa</Text>
                  <View style={styles.groundingFieldRow}>
                    <Text style={styles.groundingFieldLabel}>Estado:</Text>
                    <Text style={styles.groundingFieldValue}>
                      {detail.lidStatus === 'bad' ? 'Malo' : 'Bueno'}
                    </Text>
                  </View>
                  {!!detail.lidStatusObservation && (
                    <Text style={styles.groundingFieldValue}>
                      {detail.lidStatusObservation}
                    </Text>
                  )}
                  {!!detail.lidStatusPhoto &&
                    renderImageOrPlaceholder(
                      detail.lidStatusPhoto,
                      styles.observationPhoto,
                    )}
                </View>

                <View style={styles.card}>
                  <Text style={styles.cardTitle}>Inspección del Pozo</Text>
                  {renderGroundingBooleanItem(
                    'Señalética Numérica',
                    detail.hasSignage || {},
                  )}
                  {renderGroundingBooleanItem(
                    'Conectores en Buen Estado',
                    detail.connectorsOk || {},
                  )}
                  {renderGroundingBooleanItem(
                    'Acceso Disponible',
                    detail.hasAccess || {},
                  )}
                </View>
              </>
            )}

            {!!detail.generalObservation && (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Observación General</Text>
                <Text style={styles.generalObservation}>
                  {detail.generalObservation}
                </Text>
              </View>
            )}
          </>
        ) : (
          <>
            {renderPhotoGrid(
              detail.prePhotos?.filter((p: any) => p.category !== 'thermo'),
              'Fotos Previas (Visual)',
            )}
            {renderPhotoGrid(
              detail.prePhotos?.filter((p: any) => p.category === 'thermo'),
              'Fotos Termográficas',
            )}

            <View style={styles.card}>
              <Text style={styles.cardTitle}>Verificación de Equipos</Text>
              {Object.keys(detail.checklist || {}).length === 0 ? (
                <Text style={styles.emptyText}>Sin items verificados</Text>
              ) : (
                Object.entries(detail.checklist || {}).map(([key, value]) =>
                  renderChecklistItem(key, value as boolean),
                )
              )}
            </View>

            {detail.observations && (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Observaciones Generales</Text>
                <Text style={styles.generalObservation}>
                  {detail.observations}
                </Text>
              </View>
            )}

            {renderPhotoGrid(detail.postPhotos, 'Fotos Finales')}
          </>
        )}

        {role === 'PROVEEDOR' &&
        responseData.user_created === user?.id &&
        !responseData.id.startsWith('local-') &&
        !isReprogrammedGroundingWell ? (
          <ProviderFindingForm
            key={responseData.id}
            responseId={responseData.id}
          />
        ) : null}
        <View style={{ height: 40 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#fff',
  },
  content: {
    flex: 1,
    backgroundColor: '#F3F7FA',
    padding: 16,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 12,
  },
  loadingText: {
    fontSize: 14,
    color: '#6B7280',
  },
  emptyText: {
    fontSize: 14,
    color: '#9CA3AF',
    fontStyle: 'italic',
  },
  card: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
    shadowColor: '#000',
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#11181C',
    marginBottom: 12,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  metaLabel: {
    fontSize: 14,
    color: '#6B7280',
    fontWeight: '500',
  },
  metaValue: {
    fontSize: 14,
    color: '#11181C',
    fontWeight: '600',
    flex: 1,
  },
  photoRow: {
    flexDirection: 'row',
    gap: 8,
  },
  photo: {
    width: 100,
    height: 100,
    borderRadius: 8,
    backgroundColor: '#E5E7EB',
  },
  checklistItem: {
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
    paddingBottom: 12,
    marginBottom: 12,
  },
  checklistItemIssue: {
    borderLeftWidth: 3,
    borderLeftColor: '#EF4444',
    paddingLeft: 12,
  },
  checklistHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  checklistLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#374151',
    flex: 1,
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  statusOk: {
    backgroundColor: '#ECFDF5',
  },
  statusIssue: {
    backgroundColor: '#FEF2F2',
  },
  statusBadgeText: {
    fontSize: 11,
    fontWeight: 'bold',
    color: '#11181C',
  },
  measurementsRow: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 8,
  },
  measurementChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F9FAFB',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  measurementText: {
    fontSize: 13,
    color: '#374151',
    fontFamily: 'monospace',
  },
  observationBox: {
    backgroundColor: '#FEF2F2',
    padding: 12,
    borderRadius: 8,
    borderLeftWidth: 3,
    borderLeftColor: '#EF4444',
  },
  observationLabel: {
    fontSize: 12,
    fontWeight: 'bold',
    color: '#EF4444',
    marginBottom: 4,
  },
  observationText: {
    fontSize: 14,
    color: '#374151',
  },
  observationPhoto: {
    width: 80,
    height: 80,
    borderRadius: 6,
    marginTop: 8,
  },
  generalObservation: {
    fontSize: 14,
    color: '#374151',
    lineHeight: 20,
  },
  groundingPhoto: {
    width: '100%',
    height: 220,
    borderRadius: 8,
    backgroundColor: '#E5E7EB',
  },
  groundingFieldRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  groundingFieldLabel: {
    fontSize: 13,
    color: '#6B7280',
    fontWeight: '600',
  },
  groundingFieldValue: {
    fontSize: 14,
    color: '#11181C',
    lineHeight: 20,
  },
  reprogramRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  reprogramLabel: {
    fontSize: 13,
    color: '#6B7280',
    fontWeight: '600',
  },
  reprogramBadge: {
    fontSize: 11,
    color: '#B45309',
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    fontWeight: '700',
  },
});
