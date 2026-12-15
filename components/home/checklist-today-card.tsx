import { useMirrorRevision } from '@/services/sync-notifications';
import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { getChecklistAssetProgress } from '@/services/db/checklist-asset-progress';

interface ChecklistTypeProgress {
  id: string;
  name: string;
  total: number;
  completed: number;
}

export function ChecklistTodayCard({
  propertyId,
  onOpen,
}: {
  propertyId: string;
  onOpen: () => void;
}) {
  const mirrorRevision = useMirrorRevision();
  const [progress, setProgress] = useState<ChecklistTypeProgress[] | null>(
    null,
  );
  const [failed, setFailed] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      setFailed(false);

      async function load() {
        const { categories } = await getChecklistAssetProgress(propertyId);
        if (active) setProgress(categories);
      }

      void load().catch(() => {
        if (active) setFailed(true);
      });
      return () => {
        active = false;
      };
    }, [propertyId, mirrorRevision]),
  );

  const total = progress?.reduce((count, row) => count + row.total, 0) ?? 0;
  const completed =
    progress?.reduce((count, row) => count + row.completed, 0) ?? 0;
  const percentage = total ? Math.round((completed * 100) / total) : 0;
  const upcoming =
    progress?.filter(row => row.completed < row.total).slice(0, 2) ?? [];

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Text style={styles.title}>Checklists por revisar hoy</Text>
        <Pressable accessibilityRole="button" onPress={onOpen} hitSlop={8}>
          <Text style={styles.link}>Ver más</Text>
        </Pressable>
      </View>
      {failed ? (
        <Text style={styles.detail}>No se pudo cargar el avance.</Text>
      ) : progress === null ? (
        <Text style={styles.detail}>Cargando checklists…</Text>
      ) : total === 0 ? (
        <Text style={styles.detail}>Hoy no hay checklists programados.</Text>
      ) : (
        <>
          <Text style={styles.detail}>
            {completed} de {total} equipos completados · {percentage}%
          </Text>
          <View
            accessibilityRole="progressbar"
            accessibilityLabel="Avance de checklists"
            accessibilityValue={{ min: 0, max: 100, now: percentage }}
            style={styles.track}>
            <View style={[styles.fill, { width: `${percentage}%` }]} />
          </View>
          {upcoming.map(row => (
            <Text key={row.id} style={styles.detail}>
              {row.name} · {row.total - row.completed} pendientes
            </Text>
          ))}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    padding: 16,
    gap: 10,
    marginTop: 16,
  },
  header: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  title: { color: '#111827', fontSize: 16, fontWeight: '700' },
  link: { color: '#0E7490', fontWeight: '700' },
  detail: { color: '#475569', fontSize: 14 },
  track: {
    backgroundColor: '#E2E8F0',
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
  },
  fill: { backgroundColor: '#0891B2', height: '100%' },
});
