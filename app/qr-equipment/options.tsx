import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { GemaPropertyAccess } from '@/components/gema-property-access';
import { useUserRole } from '@/hooks/use-user-role';
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { openChecklistComponent } from '@/services/checklist-qr-scan';
import { getChecklistComponents } from '@/services/db/queries';
import { DatabaseService } from '@/services/database';
import { getChecklistLocalDate } from '@/utils/checklist-local-date';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ExtraordinaryChecklistCards } from '@/components/home/extraordinary-checklist-cards';
import { EquipmentSummaryCard } from '@/components/qr-equipment/equipment-summary-card';
import { QREquipmentActions } from '@/components/qr-equipment/qr-equipment-actions';
import type {
  QREquipmentAction,
  QREquipmentRouteParams,
} from '@/types/qr-equipment';

export default function QREquipmentOptionsScreen() {
  const params = useLocalSearchParams<{
    buildingId?: string;
    equipoId?: string;
  }>();
  const { canScanEquipment } = useUserRole();

  return (
    <GemaPropertyAccess
      enabled={canScanEquipment}
      propertyId={params.buildingId}
      equipmentId={params.equipoId}>
      <QREquipmentOptionsScreenContent />
    </GemaPropertyAccess>
  );
}

function QREquipmentOptionsScreenContent() {
  const { canUseChecklists, canSubmitChecklists, isTechnician } = useUserRole();
  const router = useRouter();
  const params = useLocalSearchParams<QREquipmentRouteParams>();

  const routeParams = useMemo<QREquipmentRouteParams>(
    () => ({
      buildingId: params.buildingId || '',
      buildingName: params.buildingName || '',
      equipamentoId: params.equipamentoId || '',
      equipamentoNombre: params.equipamentoNombre || '',
      frecuencia: params.frecuencia || 'MENSUAL',
      equipoId: params.equipoId || '',
      equipoCodigo: params.equipoCodigo || '',
      equipoUbicacion: params.equipoUbicacion || '',
      equipoDetalleUbicacion: params.equipoDetalleUbicacion || '',
    }),
    [
      params.buildingId,
      params.buildingName,
      params.equipoCodigo,
      params.equipoDetalleUbicacion,
      params.equipoId,
      params.equipoUbicacion,
      params.equipamentoId,
      params.equipamentoNombre,
      params.frecuencia,
    ],
  );

  const schedule = useQuery({
    networkMode: 'always',
    queryKey: [
      'qr-checklist-schedule',
      routeParams.buildingId,
      routeParams.equipamentoId,
    ],
    enabled:
      isTechnician && !!routeParams.buildingId && !!routeParams.equipamentoId,
    queryFn: () =>
      DatabaseService.getLocalChecklistScheduleByScope(
        routeParams.buildingId,
        routeParams.equipamentoId,
      ),
  });
  const today = getChecklistLocalDate(new Date(), schedule.data?.timezone);
  const scheduled =
    !!schedule.data &&
    schedule.data.start_date <= today &&
    (!schedule.data.end_date || schedule.data.end_date >= today);
  const components = useQuery({
    queryKey: [
      'checklist-components',
      routeParams.buildingId,
      routeParams.equipoId,
    ],
    networkMode: 'always',
    enabled: isTechnician,
    queryFn: () =>
      getChecklistComponents(routeParams.buildingId, routeParams.equipoId),
  });
  const showChecklist =
    canUseChecklists &&
    (!isTechnician || scheduled || !!components.data?.length);

  const actions = useMemo<QREquipmentAction[]>(
    () =>
      (
        [
          {
            key: 'checklist',
            title: 'Checklist',
            description: canSubmitChecklists
              ? 'Registrar la inspección operativa de este equipo.'
              : 'Consultar los checklists realizados de este equipo.',
            iconName: 'fact-check',
            onPress: () => {
              router.push({
                pathname: '/checklist/form',
                params: routeParams,
              });
            },
          },
          {
            key: 'description',
            title: 'Descripcion',
            description: 'Ver datos, ubicacion y detalle tecnico disponible.',
            iconName: 'description',
            onPress: () => {
              router.push({
                pathname: '/qr-equipment/description',
                params: routeParams,
              });
            },
          },
        ] satisfies QREquipmentAction[]
      ).filter(action => showChecklist || action.key !== 'checklist'),
    [showChecklist, canSubmitChecklists, routeParams, router],
  );

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <Pressable
          style={({ pressed }) => [
            styles.backButton,
            pressed && styles.pressed,
          ]}
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel="Volver">
          <MaterialIcons name="chevron-left" size={28} color="#111827" />
        </Pressable>
        <View>
          <Text style={styles.headerTitle}>Equipo</Text>
          <Text style={styles.headerSubtitle}>Seleccione una accion</Text>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}>
        <EquipmentSummaryCard {...routeParams} />

        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Opciones</Text>
        </View>

        {isTechnician &&
        schedule.isSuccess &&
        components.isSuccess &&
        !showChecklist ? (
          <Text>Este equipo no tiene programación regular vigente.</Text>
        ) : null}
        <QREquipmentActions actions={actions} />
        {isTechnician && (
          <ExtraordinaryChecklistCards
            propertyId={routeParams.buildingId}
            equipmentIds={[
              routeParams.equipoId,
              ...(components.data ?? []).map(item => item.equipoId),
            ]}
            onOpen={assetId =>
              openChecklistComponent(
                routeParams.buildingId,
                routeParams.equipoId,
                assetId,
              )
            }
          />
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F3F4F6',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
    paddingHorizontal: 18,
    paddingVertical: 14,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  headerTitle: {
    fontSize: 19,
    fontWeight: '800',
    color: '#111827',
  },
  headerSubtitle: {
    marginTop: 2,
    fontSize: 13,
    color: '#6B7280',
  },
  content: {
    padding: 20,
    paddingBottom: 32,
  },
  sectionHeader: {
    marginTop: 24,
    marginBottom: 12,
  },
  sectionTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#111827',
  },
  sectionDescription: {
    marginTop: 4,
    fontSize: 13,
    lineHeight: 18,
    color: '#6B7280',
  },
  pressed: {
    opacity: 0.78,
  },
});
