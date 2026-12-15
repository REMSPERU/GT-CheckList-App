import { useMemo } from 'react';
import { useNetInfo } from '@react-native-community/netinfo';
import { Image } from 'expo-image';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import {
  componentName,
  getChecklistTargets,
} from '@/services/db/checklist-catalog';
import { getChecklistComponents } from '@/services/db/queries';
import { useMirrorRevision } from '@/services/sync-notifications';
import { DatabaseService } from '@/services/database';
import {
  loadChecklistReview,
  type ChecklistReviewResponse,
} from '@/services/checklist-review';
import type { BaseEquipment } from '@/types/api';
import { getChecklistLocalDate } from '@/utils/checklist-local-date';

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object'
    ? (value as Record<string, unknown>)
    : {};
}

function Evidence({ photos }: { photos: unknown }) {
  if (!Array.isArray(photos)) return null;
  return photos.map((photo, index) => {
    const url = object(photo).public_url;
    if (typeof url !== 'string' || !url.startsWith('https://')) return null;
    return (
      <Image
        key={url + index}
        source={{ uri: url }}
        style={styles.photo}
        accessibilityLabel={`Foto de evidencia ${index + 1}`}
        contentFit="contain"
        cachePolicy="memory-disk"
      />
    );
  });
}

function ResponseCard({ response }: { response: ChecklistReviewResponse }) {
  const payload = object(response.answers_json);
  const summary = object(payload.resumen);
  const answers = Array.isArray(payload.respuestas)
    ? payload.respuestas.map(object)
    : [];
  return (
    <View style={styles.card}>
      <Text style={styles.title}>
        {new Date(response.submitted_at).toLocaleString('es-PE', {
          timeZone: 'America/Lima',
        })}
      </Text>
      <Text style={styles.meta}>{response.frequency}</Text>
      {typeof summary.estado_operatividad === 'string' && (
        <Text>
          Estado del equipo · {summary.estado_operatividad.replace(/_/g, ' ')}
        </Text>
      )}
      {typeof summary.comentario_operatividad === 'string' && (
        <Text>{summary.comentario_operatividad}</Text>
      )}
      <Evidence photos={response.evidencia_general_fotos} />
      {answers.length === 0 ? (
        <Text>Sin detalle de preguntas registrado.</Text>
      ) : (
        answers.map((a, i) => (
          <View style={styles.answer} key={String(a.pregunta_id ?? i)}>
            <Text style={styles.title}>
              {String(a.pregunta || `Pregunta ${i + 1}`)}
            </Text>
            <Text>
              {a.status_ok === true
                ? 'Conforme'
                : a.status_ok === false
                  ? 'Observado'
                  : 'Sin calificación'}
            </Text>
            <Evidence photos={a.fotos} />
            {typeof a.observacion === 'string' && <Text>{a.observacion}</Text>}
          </View>
        ))
      )}
    </View>
  );
}

/** Vista de consulta de equipos y respuestas de un inmueble asignado. */
export function ChecklistReview() {
  const router = useRouter();
  const { user } = useAuth();
  const network = useNetInfo();
  const {
    buildingId,
    equipamentoId,
    equipoId,
    equipoCodigo,
    equipamentoNombre,
  } = useLocalSearchParams<{
    buildingId: string;
    equipamentoId: string;
    equipoId?: string;
    equipoCodigo?: string;
    equipamentoNombre?: string;
  }>();
  const scope = [user?.id, buildingId, equipamentoId];
  const enabled = !!user?.id && !!buildingId && !!equipamentoId;
  const period = useQuery({
    queryKey: [
      'audit-checklist-period',
      ...scope,
      getChecklistLocalDate(new Date(), 'America/Lima'),
    ],
    enabled,
    networkMode: 'always',
    queryFn: () =>
      DatabaseService.validateLocalChecklistSchedule(
        buildingId,
        equipamentoId,
        null,
        undefined,
        { calendarPreview: true },
      ),
  });
  const frequency = period.data?.frequency;
  const start = period.data?.period_start;
  const current = useQuery({
    queryKey: ['audit-checklist-responses', ...scope, frequency, start],
    enabled: enabled && !!frequency && !!start,
    networkMode: 'always',
    retry: false,
    queryFn: () =>
      loadChecklistReview(buildingId, equipamentoId, frequency!, start!),
  });
  const revision = useMirrorRevision();
  const equipment = useQuery({
    queryKey: ['audit-checklist-equipment', ...scope, revision],
    enabled: enabled && !equipoId,
    networkMode: 'always',
    queryFn: async () => {
      const rows: BaseEquipment[] =
        await DatabaseService.getEquipmentByProperty(buildingId, {
          equipamentoId,
          rootsOnly: true,
        });
      const targets = await getChecklistTargets(buildingId, equipamentoId);
      const parents = new Set(
        targets.filter(row => row.id !== row.rootId).map(row => row.rootId),
      );
      return rows.map(item => ({
        ...item,
        hasComponents: parents.has(item.id),
      }));
    },
  });
  const children = useQuery({
    queryKey: ['audit-checklist-components', ...scope, equipoId, revision],
    enabled: enabled && !!equipoId,
    networkMode: 'always',
    queryFn: () => getChecklistComponents(buildingId, equipoId!),
  });
  const history = useQuery({
    queryKey: ['audit-checklist-history', ...scope, equipoId],
    enabled: enabled && !!equipoId,
    networkMode: 'always',
    retry: false,
    queryFn: () =>
      loadChecklistReview(
        buildingId,
        equipamentoId,
        undefined,
        undefined,
        equipoId!,
      ),
  });
  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of current.data ?? [])
      map.set(row.equipo_id, (map.get(row.equipo_id) ?? 0) + 1);
    return map;
  }, [current.data]);
  const periodRows = current.data?.filter(row => row.equipo_id === equipoId);
  const rows = history.data ?? periodRows;
  const required = period.data?.occurrences_per_day ?? 1;

  function status(id: string) {
    if (period.isLoading || current.isLoading) return 'Consultando…';
    if (period.isError || current.isError) return 'Estado sin confirmar';
    if (!start) return 'Sin programación vigente';
    if (!current.data) return 'Estado sin confirmar';
    const count = counts.get(id) ?? 0;
    if (count >= required) return 'Realizado';
    return count === 0
      ? 'Pendiente'
      : `Pendiente · ${count} de ${required} realizados`;
  }

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          onPress={() =>
            router.canGoBack() ? router.back() : router.replace('/')
          }>
          <Text style={styles.back}>Volver</Text>
        </Pressable>
        <Text accessibilityRole="header" style={styles.heading}>
          {equipoId
            ? equipoCodigo || 'Checklist del equipo'
            : equipamentoNombre || 'Checklists'}
        </Text>
        <Text style={styles.meta}>
          {equipoId ? 'Historial de checklists' : 'Estado de los equipos'} ·
          Solo lectura
        </Text>
        {(network.isConnected === false ||
          network.isInternetReachable === false) && (
          <Text style={styles.meta}>
            Sin conexión · Últimos datos descargados
          </Text>
        )}
        {start && (
          <Text style={styles.meta}>
            Período {start} a {period.data?.period_end}
          </Text>
        )}
        {equipoId && !children.data?.length && (
          <Text style={styles.title}>{status(equipoId)}</Text>
        )}
      </View>
      {equipoId ? (
        <FlatList
          data={rows ?? []}
          keyExtractor={row => row.id}
          renderItem={({ item }) => <ResponseCard response={item} />}
          contentContainerStyle={styles.list}
          onRefresh={() => {
            void history.refetch();
            if (start && frequency) void current.refetch();
          }}
          refreshing={history.isRefetching}
          ListHeaderComponent={
            <View style={{ gap: 10 }}>
              {children.isError && (
                <Pressable onPress={() => void children.refetch()}>
                  <Text style={styles.back}>
                    Reintentar carga de subcomponentes
                  </Text>
                </Pressable>
              )}
              {children.data?.map(child => (
                <Pressable
                  accessibilityRole="button"
                  key={child.equipoId}
                  style={styles.card}
                  onPress={() =>
                    router.push({
                      pathname: '/checklist/form',
                      params: { ...child },
                    })
                  }>
                  <Text style={styles.title}>
                    {componentName(child.equipamentoNombre)}
                  </Text>
                  <Text style={styles.meta}>{child.equipoCodigo}</Text>
                </Pressable>
              ))}
              {history.isError && <Text>No se pudo cargar el historial.</Text>}
            </View>
          }
          ListEmptyComponent={
            history.isLoading ? (
              <ActivityIndicator />
            ) : history.data && children.data?.length === 0 ? (
              <Text>Sin checklists realizados.</Text>
            ) : undefined
          }
        />
      ) : (
        <FlatList
          data={equipment.data ?? []}
          keyExtractor={row => row.id}
          contentContainerStyle={styles.list}
          onRefresh={() => {
            void period.refetch();
            void equipment.refetch();
            if (start && frequency) void current.refetch();
          }}
          refreshing={equipment.isRefetching || current.isRefetching}
          ListEmptyComponent={
            equipment.isLoading ? (
              <ActivityIndicator />
            ) : (
              <Text>
                {equipment.isError
                  ? 'No se pudo consultar el inventario.'
                  : 'Sin equipos disponibles.'}
              </Text>
            )
          }
          renderItem={({ item }) => (
            <Pressable
              accessibilityRole="button"
              style={styles.card}
              onPress={() =>
                router.push({
                  pathname: '/checklist/form',
                  params: {
                    buildingId,
                    equipamentoId,
                    equipoId: item.id,
                    equipoCodigo: item.codigo ?? '',
                  },
                })
              }>
              <Text style={styles.title}>
                {item.codigo || 'Equipo sin código'}
              </Text>
              <Text>
                {item.hasComponents ? 'Ver subcomponentes' : status(item.id)}
              </Text>
            </Pressable>
          )}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F3F6F6' },
  header: { backgroundColor: '#fff', padding: 16, gap: 6 },
  back: { color: '#076357', paddingVertical: 8, fontWeight: '600' },
  heading: { fontSize: 22, fontWeight: '700', color: '#12352E' },
  meta: { color: '#475569', fontSize: 14 },
  title: { fontWeight: '600', color: '#152E28', fontSize: 16 },
  list: { padding: 16, gap: 12 },
  card: {
    padding: 16,
    gap: 6,
    backgroundColor: '#fff',
    borderColor: '#D7E4DF',
    borderWidth: 1,
    borderRadius: 12,
  },
  photo: { width: '100%', height: 180 },
  answer: {
    gap: 4,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: '#C7D7D1',
    marginTop: 6,
    paddingTop: 10,
  },
});
