import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useQuery } from '@tanstack/react-query';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { QREquipmentActions } from '@/components/qr-equipment/qr-equipment-actions';
import { componentName } from '@/services/db/checklist-catalog';
import { DatabaseService } from '@/services/database';
import { useMirrorRevision } from '@/services/sync-notifications';
import type {
  QREquipmentAction,
  QREquipmentRouteParams,
} from '@/types/qr-equipment';
import { ChecklistVisitStatus } from './checklist-verification-gate';

interface Props {
  parent: QREquipmentRouteParams;
  items: QREquipmentRouteParams[];
  onSelect: (item: QREquipmentRouteParams) => void;
  onBack: () => void;
  onRetry?: () => void;
}

async function getProgress(item: QREquipmentRouteParams, now: string) {
  const schedule = await DatabaseService.validateLocalChecklistSchedule(
    item.buildingId,
    item.equipamentoId,
    item.equipoId,
    now,
    { calendarPreview: true },
  );
  if (!schedule.has_schedule) return { status: 'Sin programación' };
  if (!schedule.period_start || !schedule.occurrences_per_day) {
    return { status: 'Fuera de fecha' };
  }
  const count = schedule.current_count;
  const target = schedule.occurrences_per_day;
  if (count >= target) return { status: 'Completado', completed: true };
  return {
    status: target > 1 ? `${count} de ${target} completados` : 'Pendiente',
  };
}

export function ChecklistComponentPicker({
  parent,
  items,
  onBack,
  onSelect,
  onRetry,
}: Props) {
  const revision = useMirrorRevision();
  const progress = useQuery({
    queryKey: [
      'checklist-component-progress',
      parent.buildingId,
      parent.equipoId,
      items.map(item => [item.equipoId, item.equipamentoId]),
      revision,
    ],
    networkMode: 'always',
    gcTime: 0,
    enabled: items.length > 0,
    retry: false,
    queryFn: async () => {
      const now = new Date().toISOString();
      return Promise.all(items.map(item => getProgress(item, now)));
    },
  });
  const actions = items.map(
    (item, index): QREquipmentAction => ({
      key: item.equipoId,
      title: componentName(item.equipamentoNombre) || item.equipoCodigo,
      description: item.equipoCodigo,
      iconName: 'fact-check',
      ...progress.data?.[index],
      onPress: () => onSelect(item),
    }),
  );
  const completed = actions.filter(action => action.completed).length;
  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Volver"
          onPress={onBack}
          style={styles.back}>
          <MaterialIcons name="chevron-left" size={28} color="#111827" />
        </Pressable>
        <View style={styles.heading}>
          <Text style={styles.title}>{parent.equipoCodigo || 'Checklist'}</Text>
          <Text style={styles.subtitle}>
            {[parent.equipamentoNombre, parent.buildingName]
              .filter(Boolean)
              .join(' · ')}
          </Text>
        </View>
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        <ChecklistVisitStatus />
        <View style={styles.section}>
          <Text style={styles.label}>Subcomponentes</Text>
          {progress.data && items.length > 0 ? (
            <Text style={styles.count}>
              {completed} de {items.length} completados
            </Text>
          ) : null}
        </View>
        {onRetry ? (
          <View style={styles.warning}>
            <Text style={styles.subtitle}>
              No se pudieron cargar los subcomponentes.
            </Text>
            <Pressable accessibilityRole="button" onPress={onRetry} hitSlop={8}>
              <Text style={styles.count}>Reintentar</Text>
            </Pressable>
          </View>
        ) : null}
        <QREquipmentActions actions={actions} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F3F4F6' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
  },
  back: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8,
  },
  heading: { flex: 1 },
  title: { fontSize: 19, fontWeight: '800', color: '#111827' },
  subtitle: { fontSize: 13, lineHeight: 19, color: '#4B5563', marginTop: 2 },
  content: { padding: 20, paddingBottom: 32 },
  section: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    marginVertical: 12,
  },
  label: { fontSize: 17, fontWeight: '700', color: '#111827' },
  count: { fontSize: 13, fontWeight: '600', color: '#0E7490' },
  warning: {
    gap: 12,
    alignItems: 'flex-start',
    padding: 16,
    borderRadius: 16,
    backgroundColor: '#fff',
    marginBottom: 12,
  },
});
