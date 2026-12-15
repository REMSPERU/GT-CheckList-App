import React, {
  useCallback,
  useEffect,
  memo,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  readCameraDraft,
  storeCameraDraft,
} from '@/services/db/checklist-camera-drafts';
import { Image } from 'expo-image';
import { useMirrorRevision } from '@/services/sync-notifications';
import {
  Stack,
  useFocusEffect,
  useIsFocused,
  useLocalSearchParams,
  useRouter,
} from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import type { QREquipmentRouteParams } from '@/types/qr-equipment';
import { ChecklistScanExpiredError } from '@/services/checklist-qr-scan';
import { getChecklistComponents } from '@/services/db/queries';
import { ChecklistComponentPicker } from '@/components/maintenance/checklist/checklist-component-picker';
import { ChecklistReview } from '@/components/maintenance/checklist/checklist-review';
import { GemaPropertyAccess } from '@/components/gema-property-access';
import {
  BackHandler,
  FlatList,
  ScrollView,
  StyleSheet,
  Text,
  Pressable,
  View,
  ActivityIndicator,
  Platform,
  TextInput,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { persistLocalPhoto, saveToGallery } from '@/lib/photo-storage';
import { Ionicons } from '@expo/vector-icons';
import NetInfo from '@react-native-community/netinfo';

import { AppAlertModal } from '@/components/app-alert-modal';
import { CameraSourceSheet } from '@/components/maintenance/camera-source-sheet';
import {
  ChecklistVerificationGate,
  useChecklistVisit,
  ChecklistVisitStatus,
} from '@/components/maintenance/checklist/checklist-verification-gate';
import { QuestionChecklistItem } from '@/components/maintenance/checklist/question-checklist-item';
import type {
  ChecklistQuestionAnswer,
  PreguntaEquipamento,
} from '@/types/checklist';
import { ensureImagePermission } from '@/lib/image-permissions';
import { supabase } from '@/lib/supabase';
import type { StoredPhotoRef } from '@/services/checklist-storage.service';
import { supabaseChecklistScheduleService } from '@/services/supabase-checklist-schedule.service';
import { DatabaseService } from '@/services/database';
import { getAssetChecklistExclusions } from '@/services/checklist-asset-exclusions';
import { getChecklistPropertyTemplate } from '@/services/checklist-property-template';
import { useUserRole } from '@/hooks/use-user-role';
import { syncService } from '@/services/sync';
import {
  pendingRoom,
  roomPeriod,
  type ChecklistRoom,
} from '@/services/db/checklist-rooms';
import { getLocalProviderFindings } from '@/services/db/provider-findings';
import type { ProviderFinding } from '@/types/provider-finding';
import { getLocalExtraordinaryChecklists } from '@/services/db/extraordinary-checklists';
import { useAuth } from '@/contexts/AuthContext';
import { type ChecklistVerification } from '@/types/checklist-verification';

type AnswerErrors = Record<string, { observation?: string; photos?: string }>;
type EquipmentOperationalStatus = 'operativo' | 'stand_by' | 'inoperativo';

interface ChecklistAnswerJsonItem {
  pregunta_id: string;
  pregunta: string;
  orden: number;
  ponderado: number | string | null;
  weight_unit?: 'fraction';
  status_ok: boolean | null;
  observacion: string | null;
  fotos: StoredPhotoRef[];
}

interface ChecklistAnswersJson {
  version: 1;
  respuestas: ChecklistAnswerJsonItem[];
  checklist_template_id?: string;
  provider_finding_ids?: string[];
  verification?: ChecklistVerification;
  resumen: {
    total_preguntas: number;
    total_ok: number;
    total_observadas: number;
    total_fotos: number;
    puntaje_obtenido: number | null;
    ponderado_total: number;
    estado_operatividad: EquipmentOperationalStatus;
    stand_by_verificado?: boolean;
    comentario_operatividad: string | null;
  };
}

interface ChecklistResponseInsert {
  client_submission_id: string;
  user_created: string;
  equipamento_id: string;
  equipamento_nombre: string;
  equipo_id: string;
  equipo_codigo: string;
  equipo_ubicacion: string;
  building_name: string;
  frequency: string;
  period_start: string;
  period_end: string;
  respuestas_json: ChecklistAnswersJson;
  evidencia_general_fotos: StoredPhotoRef[];
  total_questions: number;
  total_ok: number;
  total_observed: number;
  total_photos: number;
  form_started_at: string;
  first_interaction_at: string | null;
  submitted_at: string;
  duration_seconds: number;
  interaction_count: number;
  checklist_schedule_id?: string | null;
  extraordinary_assignment_id?: string;
}

function generateClientSubmissionId() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, char => {
    const value = Math.floor(Math.random() * 16);
    const output = char === 'x' ? value : (value & 0x3) | 0x8;
    return output.toString(16);
  });
}

function buildLocalPhotoRef(uri: string): StoredPhotoRef {
  return {
    bucket: 'local',
    path: uri,
    public_url: uri,
  };
}

interface ChecklistSchedulePreview {
  isLoading: boolean;
  hasSchedule: boolean;
  allowed: boolean;
  message: string;
  frequency: string;
  currentCount: number;
  occurrencesPerDay: number | null;
  windowStart: string | null;
  windowEnd: string | null;
  periodStart: string | null;
  periodEnd: string | null;
}

function getPeriodFromFrequency(frequencyRaw: string) {
  const frequency = frequencyRaw.toUpperCase();
  const now = new Date();
  const start = new Date(now);
  const end = new Date(now);

  if (frequency === 'DIARIA' || frequency === 'INTERDIARIA') {
    start.setHours(0, 0, 0, 0);
    end.setHours(23, 59, 59, 999);
  } else if (frequency === 'SEMANAL') {
    const day = now.getDay();
    const offset = day === 0 ? 6 : day - 1;
    start.setDate(now.getDate() - offset);
    start.setHours(0, 0, 0, 0);
    end.setTime(start.getTime() + 7 * 24 * 60 * 60 * 1000 - 1);
  } else if (frequency === 'QUINCENAL') {
    start.setDate(now.getDate() <= 15 ? 1 : 16);
    start.setHours(0, 0, 0, 0);

    if (now.getDate() <= 15) {
      end.setDate(15);
      end.setHours(23, 59, 59, 999);
    } else {
      end.setMonth(start.getMonth() + 1, 1);
      end.setTime(end.getTime() - 1);
    }
  } else {
    start.setDate(1);
    start.setHours(0, 0, 0, 0);
    end.setMonth(start.getMonth() + 1);
    end.setTime(end.getTime() - 1);
  }

  const formatLocalDate = (date: Date) => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  const periodStart = formatLocalDate(start);
  const periodEnd = formatLocalDate(end);

  return { periodStart, periodEnd };
}

function formatDateToSpanish(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return value;
  }

  const [year, month, day] = value.split('-');
  return `${day}-${month}-${year}`;
}

function getLimaDateString(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Lima',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const year = parts.find(part => part.type === 'year')?.value;
  const month = parts.find(part => part.type === 'month')?.value;
  const day = parts.find(part => part.type === 'day')?.value;

  if (!year || !month || !day) {
    return date.toISOString().slice(0, 10);
  }

  return `${year}-${month}-${day}`;
}

function buildFriendlyRestrictionMessage(
  reason: string,
  windowLabel: string,
  limitLabel: string,
) {
  const normalized = reason
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  if (normalized.includes('aun no inicia'))
    return 'La programación aún no empieza.';
  if (normalized.includes('ya vencio')) return 'La programación venció.';
  if (normalized.includes('rango horario') && windowLabel !== '-')
    return 'Horario permitido de ' + windowLabel + '.';
  if (normalized.includes('frecuencia'))
    return 'Hoy no corresponde este checklist.';
  if (normalized.includes('maximo'))
    return (
      'Límite de registros alcanzado' +
      (limitLabel === '-' ? '' : ' (' + limitLabel + ')') +
      '.'
    );
  return reason;
}

function buildChecklistAnswersJson(
  questions: PreguntaEquipamento[],
  answers: Record<string, ChecklistQuestionAnswer>,
  uploadedQuestionPhotos: Record<string, StoredPhotoRef[]>,
  operationalStatus: EquipmentOperationalStatus,
  operationalComment: string,
  standbyVerified: boolean,
): ChecklistAnswersJson {
  const questionMap = new Map(questions.map(item => [item.id, item]));
  const trimmedOperationalComment = operationalComment.trim();

  const respuestas = Object.values(answers).map(answer => {
    const question = questionMap.get(answer.preguntaId);
    const isStandBy = operationalStatus === 'stand_by';
    const isInoperativo = operationalStatus === 'inoperativo';
    const statusOk = isStandBy
      ? null
      : isInoperativo
        ? false
        : answer.status === true;

    return {
      pregunta_id: answer.preguntaId,
      pregunta: question?.pregunta || '',
      orden: question?.orden || 0,
      ponderado: isStandBy ? null : (question?.ponderado ?? null),
      weight_unit: question?.weight_unit,
      status_ok: statusOk,
      observacion: isInoperativo
        ? trimmedOperationalComment
          ? `Equipo inoperativo: ${trimmedOperationalComment}`
          : 'Equipo inoperativo'
        : isStandBy
          ? 'Equipo en stand by'
          : answer.status === false
            ? answer.observacion.trim()
            : null,
      fotos:
        operationalStatus === 'operativo' && answer.status === false
          ? (uploadedQuestionPhotos[answer.preguntaId] ?? [])
          : [],
    };
  });

  const scorableResponses = operationalStatus === 'stand_by' ? [] : respuestas;
  const totalObservadas = scorableResponses.filter(
    item => item.status_ok === false,
  ).length;
  const totalOk = scorableResponses.filter(
    item => item.status_ok === true,
  ).length;
  const totalFotos = respuestas.reduce(
    (acc, item) => acc + item.fotos.length,
    0,
  );
  const ponderadoTotal = scorableResponses.reduce(
    (acc, item) => acc + parseQuestionWeight(item.ponderado),
    0,
  );
  const puntajeObtenido =
    operationalStatus === 'stand_by'
      ? null
      : scorableResponses.reduce(
          (acc, item) =>
            acc + (item.status_ok ? parseQuestionWeight(item.ponderado) : 0),
          0,
        );

  return {
    version: 1,
    checklist_template_id: questions[0]?.template_id,
    respuestas,
    resumen: {
      total_preguntas: scorableResponses.length,
      total_ok: totalOk,
      total_observadas: totalObservadas,
      total_fotos: totalFotos,
      puntaje_obtenido: puntajeObtenido,
      ponderado_total: ponderadoTotal,
      estado_operatividad: operationalStatus,
      ...(operationalStatus === 'stand_by'
        ? { stand_by_verificado: standbyVerified }
        : {}),
      comentario_operatividad: trimmedOperationalComment || null,
    },
  };
}

function parseQuestionWeight(
  value: number | string | null | undefined,
): number {
  if (value === null || value === undefined || value === '') return 0;

  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

interface ChecklistQuestionRowProps {
  question: PreguntaEquipamento;
  index: number;
  answer: ChecklistQuestionAnswer;
  error?: { observation?: string; photos?: string };
  disabled: boolean;
  onStatusChange: (questionId: string, status: boolean) => void;
  onObservationChange: (questionId: string, text: string) => void;
  onAddPhoto: (questionId: string) => void;
  onRemovePhoto: (questionId: string, index: number) => void;
}

const ChecklistQuestionRow = memo(function ChecklistQuestionRow({
  question,
  index,
  answer,
  error,
  disabled,
  onStatusChange,
  onObservationChange,
  onAddPhoto,
  onRemovePhoto,
}: ChecklistQuestionRowProps) {
  const handleStatus = useCallback(
    (status: boolean) => {
      onStatusChange(question.id, status);
    },
    [onStatusChange, question.id],
  );

  const handleObservation = useCallback(
    (text: string) => {
      onObservationChange(question.id, text);
    },
    [onObservationChange, question.id],
  );

  const handleAddPhoto = useCallback(() => {
    onAddPhoto(question.id);
  }, [onAddPhoto, question.id]);

  const handleRemovePhoto = useCallback(
    (indexToRemove: number) => {
      onRemovePhoto(question.id, indexToRemove);
    },
    [onRemovePhoto, question.id],
  );

  return (
    <QuestionChecklistItem
      order={index + 1}
      question={question.pregunta}
      value={{
        status: answer.status,
        observation: answer.observacion,
        photoUris: answer.photoUris,
      }}
      onChangeStatus={handleStatus}
      onChangeObservation={handleObservation}
      onAddPhoto={handleAddPhoto}
      onRemovePhoto={handleRemovePhoto}
      errors={error}
      disabled={disabled}
    />
  );
});

export default function ChecklistFormScreen() {
  const params = useLocalSearchParams<{
    buildingId?: string;
    equipamentoId?: string;
    equipoId?: string;
  }>();
  const { canUseChecklists, canSubmitChecklists } = useUserRole();
  const isFocused = useIsFocused();
  if (canSubmitChecklists && !isFocused) return null;

  return (
    <GemaPropertyAccess
      enabled={canUseChecklists}
      propertyId={params.buildingId}
      equipmentId={params.equipoId}>
      {canSubmitChecklists ? (
        <ChecklistVerificationGate
          propertyId={params.buildingId ?? ''}
          equipmentTypeId={params.equipamentoId ?? ''}
          equipmentId={params.equipoId ?? ''}>
          <ChecklistAssetVisit />
        </ChecklistVerificationGate>
      ) : (
        <ChecklistReview />
      )}
    </GemaPropertyAccess>
  );
}

type ChecklistParams = QREquipmentRouteParams & { extraordinaryId?: string };

function ChecklistAssetVisit() {
  const params = useLocalSearchParams<ChecklistParams>();
  const router = useRouter();
  const [selected, setSelected] = useState<QREquipmentRouteParams | null>(null);
  const parentId = params.equipoId;
  const components = useQuery({
    queryKey: ['checklist-components', params.buildingId, parentId],
    networkMode: 'always',
    enabled: !params.extraordinaryId,
    queryFn: () => getChecklistComponents(params.buildingId, parentId),
  });
  const back = useCallback(() => {
    if (selected) setSelected(null);
    else router.back();
  }, [router, selected]);
  useFocusEffect(
    useCallback(() => {
      if (!selected) return;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        setSelected(null);
        return true;
      });
      return () => sub.remove();
    }, [selected]),
  );

  if (!params.extraordinaryId && !selected) {
    if (components.isPending) {
      return (
        <View style={styles.loaderWrap}>
          <ActivityIndicator size="large" color="#0891B2" />
        </View>
      );
    }
    if (components.isError || components.data.length > 0) {
      return (
        <ChecklistComponentPicker
          parent={params}
          items={components.data ?? []}
          onBack={back}
          onSelect={setSelected}
          onRetry={
            components.isError ? () => void components.refetch() : undefined
          }
        />
      );
    }
  }
  return (
    <>
      <Stack.Screen options={{ gestureEnabled: !selected }} />
      <ChecklistFormScreenContent
        key={params.extraordinaryId ?? selected?.equipoId ?? params.equipoId}
        params={selected ?? params}
        onBack={back}
      />
    </>
  );
}

function ChecklistFormScreenContent({
  params,
  onBack,
  room,
  onRoomSaved,
}: {
  room?: ChecklistRoom;
  onRoomSaved?: () => void;
  params: ChecklistParams;
  onBack: () => void;
}) {
  const router = useRouter();
  const { user } = useAuth();
  const mirrorRevision = useMirrorRevision();
  const signedInUserId = user?.id;
  const { canScheduleChecklists, isTechnician } = useUserRole();
  const [questions, setQuestions] = useState<PreguntaEquipamento[]>([]);
  const [providerFindings, setProviderFindings] = useState<ProviderFinding[]>(
    [],
  );
  const [answers, setAnswers] = useState<
    Record<string, ChecklistQuestionAnswer>
  >({});
  const [operationalStatus, setOperationalStatus] =
    useState<EquipmentOperationalStatus>('operativo');
  const [standbyVerified, setStandbyVerified] = useState(false);
  const [operationalComment, setOperationalComment] = useState('');
  const [errors, setErrors] = useState<AnswerErrors>({});
  const [generalPhotoUris, setGeneralPhotoUris] = useState<string[]>([]);
  const [generalPhotoError, setGeneralPhotoError] = useState('');
  const [alertState, setAlertState] = useState({
    visible: false,
    title: '',
    message: '',
  });
  const [isCameraSheetVisible, setIsCameraSheetVisible] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const photoInFlight = useRef(false);
  const [isAttachingPhoto, setIsAttachingPhoto] = useState(false);
  const saveInFlight = useRef(false);
  const [isSaving, setIsSaving] = useState(false);
  const [schedulePreview, setSchedulePreview] =
    useState<ChecklistSchedulePreview>({
      isLoading: Boolean(params.buildingId && params.equipamentoId),
      hasSchedule: false,
      allowed: true,
      message: 'No hay programación activa para este checklist.',
      frequency: '',
      currentCount: 0,
      occurrencesPerDay: null,
      windowStart: null,
      windowEnd: null,
      periodStart: null,
      periodEnd: null,
    });
  const excludedAtOpen = useRef(new Set<string>());
  const cameraTarget = useRef('general');
  const [visitDate] = useState(() => getLimaDateString());
  const cameraDraftKey = JSON.stringify([
    signedInUserId,
    params.buildingId,
    params.equipoId,
    params.extraordinaryId,
    visitDate,
    room?.id,
    room?.version,
  ]);
  const [startedAtMs] = useState(() => Date.now());
  const firstInteractionAtMsRef = useRef<number | null>(null);
  const interactionCountRef = useRef<number>(0);
  const onPhotoSelectedRef = useRef<((uri: string) => void) | null>(null);
  const alertActionRef = useRef<(() => void) | null>(null);

  const frecuencia = (params.frecuencia || 'MENSUAL').toUpperCase();
  const { periodStart, periodEnd } = useMemo(
    () => getPeriodFromFrequency(frecuencia),
    [frecuencia],
  );
  const periodStartLabel = useMemo(
    () => formatDateToSpanish(periodStart),
    [periodStart],
  );
  const periodEndLabel = useMemo(
    () => formatDateToSpanish(periodEnd),
    [periodEnd],
  );
  const { periodStart: scheduledStart, periodEnd: scheduledEnd } =
    schedulePreview;
  let headerPeriodLabel = null;
  if (!schedulePreview.isLoading) {
    if (!schedulePreview.hasSchedule) {
      headerPeriodLabel = periodStartLabel;
    } else if (scheduledStart) {
      headerPeriodLabel = formatDateToSpanish(scheduledStart);
      if (scheduledEnd && scheduledEnd !== scheduledStart) {
        headerPeriodLabel += ` al ${formatDateToSpanish(scheduledEnd)}`;
      }
    }
  }
  const isNormalChecklistFlow = operationalStatus === 'operativo';
  const visibleQuestions = isNormalChecklistFlow ? questions : [];

  useEffect(() => {
    let active = true;
    if (!room && isTechnician && params.equipoId) {
      void DatabaseService.getSession()
        .then(session =>
          session?.user_id
            ? getLocalProviderFindings(session.user_id, params.equipoId)
            : [],
        )
        .then(findings => {
          if (active) setProviderFindings(findings);
        })
        .catch(error => console.warn('Error leyendo hallazgos:', error));
    }
    return () => {
      active = false;
    };
  }, [isTechnician, params.equipoId, room]);

  const showAppAlert = useCallback(
    (title: string, message: string, onClose?: () => void) => {
      alertActionRef.current = onClose || null;
      setAlertState({
        visible: true,
        title,
        message,
      });
    },
    [],
  );

  const closeAppAlert = useCallback(() => {
    setAlertState(prev => ({ ...prev, visible: false }));
    const action = alertActionRef.current;
    alertActionRef.current = null;
    if (action) {
      action();
    }
  }, []);

  useEffect(() => {
    let isMounted = true;

    const loadQuestions = async () => {
      if (!params.equipamentoId) {
        setIsLoading(false);
        return;
      }

      setIsLoading(true);
      try {
        const template = room
          ? { ...room, equipamento_id: params.equipamentoId, created_at: '' }
          : params.buildingId
            ? await getChecklistPropertyTemplate(
                params.buildingId,
                params.equipamentoId,
              )
            : null;
        let rows: PreguntaEquipamento[] = template
          ? template.questions.map((question, index) => ({
              id: question.id,
              equipamento_id: template.equipamento_id,
              pregunta: question.text,
              orden: index + 1,
              activa: true,
              ponderado: question.weight,
              weight_unit: 'fraction',
              template_id: template.id,
              created_at: template.created_at,
              updated_at: template.created_at,
            }))
          : await DatabaseService.getChecklistQuestionsByEquipamento(
              params.equipamentoId,
            );

        if (!room && rows.length === 0) {
          const network = await NetInfo.fetch();
          const isOnline =
            network.isConnected && network.isInternetReachable !== false;
          const session = isOnline
            ? (await supabase.auth.getSession()).data.session
            : null;
          if (!session) {
            if (isMounted) {
              setQuestions([]);
              setAnswers({});
              showAppAlert(
                'Preguntas no disponibles',
                'Conéctate e inicia sesión para descargar las preguntas del checklist.',
              );
            }
            return;
          }

          const { data, error } = await supabase
            .from('preguntas_equipamento')
            .select('*')
            .eq('equipamento_id', params.equipamentoId)
            .eq('activa', true)
            .order('orden', { ascending: true });

          if (error) {
            throw error;
          }

          rows = (data || []) as PreguntaEquipamento[];
        }

        if (!room && params.equipoId) {
          const excluded = await getAssetChecklistExclusions(params.equipoId);
          if (!isMounted) return;
          excludedAtOpen.current = excluded;
          rows = rows.filter(row => !excluded.has(row.id));
        }
        if (!isMounted) return;
        setQuestions(rows);

        const nextAnswers: Record<string, ChecklistQuestionAnswer> = {};
        rows.forEach(row => {
          nextAnswers[row.id] = {
            preguntaId: row.id,
            status: true,
            observacion: '',
            photoUris: [],
          };
        });
        const draft = signedInUserId
          ? await readCameraDraft(cameraDraftKey, rows)
          : null;
        if (!isMounted) return;
        if (draft) {
          if (draft.target && Platform.OS === 'android') {
            const result = await ImagePicker.getPendingResultAsync().catch(
              () => null,
            );
            if (
              result &&
              'assets' in result &&
              result.assets?.length &&
              isMounted
            ) {
              const uri = await persistLocalPhoto(result.assets[0].uri).catch(
                () => null,
              );
              if (uri) {
                if (draft.target === 'general')
                  draft.generalPhotoUris.push(uri);
                else draft.answers[draft.target]?.photoUris.push(uri);
              }
            }
            delete draft.target;
            await storeCameraDraft(cameraDraftKey, rows, draft);
          }
          if (!isMounted) return;
        }
        setGeneralPhotoUris(draft?.generalPhotoUris ?? []);
        setOperationalStatus(draft?.operationalStatus ?? 'operativo');
        setStandbyVerified(
          draft?.operationalStatus === 'stand_by' &&
            draft.standbyVerified === true,
        );
        setOperationalComment(draft?.operationalComment ?? '');
        setAnswers(draft?.answers ?? nextAnswers);
      } catch (error) {
        if (!isMounted) return;
        setQuestions([]);
        setAnswers({});
        console.error('Error loading checklist questions:', error);
        showAppAlert(
          'Error',
          'No se pudieron cargar las preguntas del checklist.',
        );
      } finally {
        if (isMounted) setIsLoading(false);
      }
    };

    void loadQuestions();
    return () => {
      isMounted = false;
    };
  }, [
    params.buildingId,
    params.equipamentoId,
    params.equipoId,
    showAppAlert,
    cameraDraftKey,
    room,
    signedInUserId,
  ]);

  useEffect(() => {
    let isMounted = true;

    const loadSchedulePreview = async () => {
      if (!params.buildingId || !params.equipamentoId) {
        return;
      }

      if (params.extraordinaryId) {
        const session = await DatabaseService.getSession().catch(() => null);
        const assignments =
          isTechnician && session?.user_id
            ? await getLocalExtraordinaryChecklists(session.user_id).catch(
                () => [],
              )
            : [];
        const assignment = assignments.find(
          item =>
            item.id === params.extraordinaryId &&
            item.asset_id === params.equipoId &&
            item.buildingId === params.buildingId &&
            item.equipamentoId === params.equipamentoId,
        );
        const today = getLimaDateString();
        const allowed = Boolean(
          assignment &&
          today >= assignment.start_date &&
          today <= assignment.end_date,
        );
        if (!isMounted) return;
        setSchedulePreview({
          isLoading: false,
          hasSchedule: Boolean(assignment),
          allowed,
          message:
            allowed && assignment
              ? assignment.reason
              : 'Esta inspección no está disponible. Revisa las fechas o sincroniza los datos.',
          frequency: 'EXTRAORDINARIA',
          currentCount: 0,
          occurrencesPerDay: null,
          windowStart: null,
          windowEnd: null,
          periodStart: assignment?.start_date ?? null,
          periodEnd: assignment?.end_date ?? null,
        });
        return;
      }

      try {
        const result =
          await supabaseChecklistScheduleService.validateChecklistSubmission(
            params.buildingId,
            params.equipamentoId,
            params.equipoId,
          );
        const calendarValidation = result.has_schedule
          ? null
          : await DatabaseService.validateLocalChecklistWorkingDay(
              getLimaDateString(),
            );

        if (!isMounted) {
          return;
        }

        if (calendarValidation && !calendarValidation.allowed) {
          setSchedulePreview({
            isLoading: false,
            hasSchedule: true,
            allowed: false,
            message:
              calendarValidation.reason ||
              'Hoy es un dia no laborable segun el calendario de checklist.',
            frequency: '',
            currentCount: 0,
            occurrencesPerDay: null,
            windowStart: null,
            windowEnd: null,
            periodStart: null,
            periodEnd: null,
          });
          return;
        }

        if (!result.has_schedule) {
          setSchedulePreview({
            isLoading: false,
            hasSchedule: false,
            allowed: true,
            message: 'No hay programación activa para este checklist.',
            frequency: '',
            currentCount: 0,
            occurrencesPerDay: null,
            windowStart: null,
            windowEnd: null,
            periodStart: null,
            periodEnd: null,
          });
          return;
        }

        const windowLabel =
          result.window_start && result.window_end
            ? `${result.window_start.slice(0, 5)} - ${result.window_end.slice(0, 5)}`
            : '-';
        const limitLabel =
          typeof result.occurrences_per_day === 'number'
            ? `${result.current_count}/${result.occurrences_per_day}`
            : '-';
        const restrictionCopy = buildFriendlyRestrictionMessage(
          result.reason || 'Fuera de programación.',
          windowLabel,
          limitLabel,
        );

        setSchedulePreview({
          isLoading: false,
          hasSchedule: true,
          allowed: result.allowed,
          message: result.allowed
            ? result.window_start && result.window_end
              ? `Horario ${windowLabel}.`
              : 'Disponible hoy.'
            : restrictionCopy,
          frequency: result.frequency || '',
          currentCount: result.current_count,
          occurrencesPerDay: result.occurrences_per_day,
          windowStart: result.window_start,
          windowEnd: result.window_end,
          periodStart: result.period_start,
          periodEnd: result.period_end,
        });
      } catch (error) {
        console.error('Error checking checklist schedule preview:', error);
        if (!isMounted) {
          return;
        }
        setSchedulePreview({
          isLoading: false,
          hasSchedule: false,
          allowed: true,
          message:
            'No se pudo verificar el horario. Vuelve a abrir el checklist.',
          frequency: '',
          currentCount: 0,
          occurrencesPerDay: null,
          windowStart: null,
          windowEnd: null,
          periodStart: null,
          periodEnd: null,
        });
      }
    };

    loadSchedulePreview();

    return () => {
      isMounted = false;
    };
  }, [
    mirrorRevision,
    isTechnician,
    params.buildingId,
    params.equipoId,
    params.equipamentoId,
    params.extraordinaryId,
  ]);

  const updateAnswer = useCallback(
    (
      questionId: string,
      updater: (prev: ChecklistQuestionAnswer) => ChecklistQuestionAnswer,
    ) => {
      setAnswers(prev => ({
        ...prev,
        [questionId]: updater(prev[questionId]),
      }));
    },
    [],
  );

  const registerInteraction = useCallback(() => {
    interactionCountRef.current += 1;
    if (firstInteractionAtMsRef.current === null) {
      firstInteractionAtMsRef.current = Date.now();
    }
  }, []);

  const openCameraSheet = useCallback(
    (onUriSelected: (uri: string) => void) => {
      if (photoInFlight.current || saveInFlight.current) return;
      onPhotoSelectedRef.current = onUriSelected;
      setIsCameraSheetVisible(true);
    },
    [],
  );

  const handleTakePhoto = useCallback(async () => {
    setIsCameraSheetVisible(false);

    const onSelected = onPhotoSelectedRef.current;
    onPhotoSelectedRef.current = null;
    if (!onSelected || photoInFlight.current || saveInFlight.current) return;
    photoInFlight.current = true;
    setIsAttachingPhoto(true);
    try {
      const granted = await ensureImagePermission('camera', {
        deniedMessage: 'Debe habilitar el acceso a la cámara para tomar fotos.',
      });
      if (!granted) return;

      if (!signedInUserId) throw new Error('Sesión no disponible');
      const draft = {
        answers,
        generalPhotoUris,
        operationalStatus,
        operationalComment,
        standbyVerified,
      };
      const target = cameraTarget.current;
      await storeCameraDraft(cameraDraftKey, questions, { ...draft, target });
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 0.5,
      });
      if (result.canceled || !result.assets.length) {
        await storeCameraDraft(cameraDraftKey, questions, draft);
        return;
      }

      const photoUri = await persistLocalPhoto(result.assets[0].uri);
      const answer = answers[target];
      await storeCameraDraft(cameraDraftKey, questions, {
        ...draft,
        ...(answer
          ? {
              answers: {
                ...answers,
                [target]: {
                  ...answer,
                  photoUris: [...answer.photoUris, photoUri],
                },
              },
            }
          : { generalPhotoUris: [...generalPhotoUris, photoUri] }),
      });
      onSelected(photoUri);
      void saveToGallery(photoUri);
    } catch {
      showAppAlert(
        'Foto no guardada',
        'Vuelve a tomar la foto para adjuntarla al checklist.',
      );
    } finally {
      photoInFlight.current = false;
      setIsAttachingPhoto(false);
    }
  }, [
    showAppAlert,
    cameraDraftKey,
    questions,
    answers,
    generalPhotoUris,
    operationalStatus,
    operationalComment,
    standbyVerified,
    signedInUserId,
  ]);

  const persistDraft = useCallback(
    () =>
      storeCameraDraft(cameraDraftKey, questions, {
        answers,
        generalPhotoUris,
        operationalStatus,
        operationalComment,
        standbyVerified,
      }),
    [
      cameraDraftKey,
      questions,
      answers,
      generalPhotoUris,
      operationalStatus,
      operationalComment,
      standbyVerified,
    ],
  );

  useEffect(() => {
    if (
      !signedInUserId ||
      !questions.length ||
      isLoading ||
      isSaving ||
      isAttachingPhoto
    )
      return;
    const timer = setTimeout(() => {
      if (photoInFlight.current || saveInFlight.current) return;
      void persistDraft().catch(() => {});
    }, 500);
    return () => clearTimeout(timer);
  }, [
    signedInUserId,
    questions.length,
    isLoading,
    isSaving,
    isAttachingPhoto,
    persistDraft,
  ]);

  const handleCloseCameraSheet = useCallback(() => {
    setIsCameraSheetVisible(false);
    onPhotoSelectedRef.current = null;
  }, []);

  const handleStatusChange = useCallback(
    (questionId: string, status: boolean) => {
      registerInteraction();
      updateAnswer(questionId, prev => ({
        ...prev,
        status,
      }));
      setErrors(prev => ({ ...prev, [questionId]: {} }));
    },
    [registerInteraction, updateAnswer],
  );

  const handleOperationalStatusChange = useCallback(
    (nextStatus: EquipmentOperationalStatus) => {
      registerInteraction();
      if (nextStatus !== 'stand_by') setStandbyVerified(false);
      setOperationalStatus(nextStatus);
      setErrors({});
      setGeneralPhotoError('');
    },
    [registerInteraction],
  );

  const handleObservationChange = useCallback(
    (questionId: string, text: string) => {
      registerInteraction();
      updateAnswer(questionId, prev => ({ ...prev, observacion: text }));
    },
    [registerInteraction, updateAnswer],
  );

  const handleOperationalCommentChange = useCallback(
    (text: string) => {
      registerInteraction();
      setOperationalComment(text);
    },
    [registerInteraction],
  );

  const handleAddQuestionPhoto = useCallback(
    (questionId: string) => {
      cameraTarget.current = questionId;
      openCameraSheet(uri => {
        registerInteraction();
        updateAnswer(questionId, prev => ({
          ...prev,
          photoUris: [...prev.photoUris, uri],
        }));
      });
    },
    [openCameraSheet, registerInteraction, updateAnswer],
  );

  const handleRemovePhoto = useCallback(
    (questionId: string, index: number) => {
      registerInteraction();
      updateAnswer(questionId, prev => ({
        ...prev,
        photoUris: prev.photoUris.filter((_, i) => i !== index),
      }));
    },
    [registerInteraction, updateAnswer],
  );

  const handleAddGeneralPhoto = useCallback(() => {
    cameraTarget.current = 'general';
    openCameraSheet(uri => {
      registerInteraction();
      setGeneralPhotoUris(prev => [...prev, uri]);
      setGeneralPhotoError('');
    });
  }, [openCameraSheet, registerInteraction]);

  const handleRemoveGeneralPhoto = useCallback(
    (index: number) => {
      registerInteraction();
      setGeneralPhotoUris(prev => prev.filter((_, i) => i !== index));
    },
    [registerInteraction],
  );

  const validate = useCallback(() => {
    const nextErrors: AnswerErrors = {};
    let hasErrors = false;

    questions.forEach(question => {
      const answer = answers[question.id];
      if (!answer) return;

      if (operationalStatus === 'operativo' && answer.status === false) {
        const itemError: { observation?: string; photos?: string } = {};

        if (!answer.observacion.trim()) {
          itemError.observation = 'Agrega una observación.';
        }

        if (answer.photoUris.length === 0) {
          itemError.photos = 'Agrega una foto.';
        }

        if (itemError.observation || itemError.photos) {
          hasErrors = true;
          nextErrors[question.id] = itemError;
        }
      }
    });

    if (generalPhotoUris.length === 0) {
      hasErrors = true;
      setGeneralPhotoError(
        operationalStatus === 'operativo'
          ? 'Agrega una foto general.'
          : 'Agrega una foto del equipo.',
      );
    } else {
      setGeneralPhotoError('');
    }

    setErrors(nextErrors);
    return !hasErrors;
  }, [answers, generalPhotoUris.length, operationalStatus, questions]);

  const checkAlreadySubmitted = useCallback(async () => {
    const localCounts = await DatabaseService.getChecklistCountsByEquipo(
      params.buildingId,
      params.equipamentoId,
      frecuencia,
      periodStart,
    );
    const existing = localCounts.find(
      item => item.equipo_id === params.equipoId,
    );
    return (
      !!existing &&
      Number(existing.synced_count || 0) + Number(existing.pending_count || 0) >
        0
    );
  }, [
    frecuencia,
    params.buildingId,
    params.equipamentoId,
    params.equipoId,
    periodStart,
  ]);

  const visit = useChecklistVisit();
  // Android can restart the activity after a permission change in Settings.
  async function enableLocation() {
    if (
      !visit?.requestLocation ||
      saveInFlight.current ||
      photoInFlight.current
    )
      return;
    saveInFlight.current = true;
    setIsSaving(true);
    try {
      await persistDraft();
      visit.requestLocation();
    } catch {
      showAppAlert(
        'No se pudo guardar el borrador',
        'Vuelve a intentarlo antes de abrir Ajustes.',
      );
    } finally {
      saveInFlight.current = false;
      setIsSaving(false);
    }
  }

  const [pending, setPending] = useState<ChecklistRoom | null>(null);
  const [covered, setCovered] = useState(false);
  const finishRoom = useCallback(() => setPending(null), []);

  // A colleague can finish while this form is open. Never discard work in progress.
  useEffect(() => {
    if (!room || !signedInUserId || isSaving || isAttachingPhoto || isLoading)
      return;
    let active = true;
    void pendingRoom(signedInUserId, params.buildingId, params.equipoId, true)
      .then(latest => {
        if (!active || latest?.id !== room.id) return;
        const done = latest.completed === roomPeriod(room.frequency);
        setCovered(done);
      })
      .catch(() => {
        /* Revalidated during save. */
      });
    return () => {
      active = false;
    };
  }, [
    room,
    signedInUserId,
    params.buildingId,
    params.equipoId,
    mirrorRevision,
    isSaving,
    isAttachingPhoto,
    isLoading,
  ]);
  useEffect(() => {
    if (
      covered &&
      !isSaving &&
      !isAttachingPhoto &&
      !isCameraSheetVisible &&
      !interactionCountRef.current &&
      !generalPhotoUris.length &&
      !Object.values(answers).some(
        a => a.status === false || a.photoUris.length,
      )
    ) {
      onRoomSaved?.();
    }
  }, [
    covered,
    isSaving,
    isAttachingPhoto,
    isCameraSheetVisible,
    onRoomSaved,
    answers,
    generalPhotoUris.length,
  ]);

  // Keep the asset form mounted while completing the shared checklist.
  useEffect(() => {
    if (
      !isTechnician ||
      room ||
      pending ||
      !signedInUserId ||
      !visit?.verified ||
      params.extraordinaryId ||
      !schedulePreview.hasSchedule ||
      !schedulePreview.allowed ||
      isSaving
    )
      return;
    let active = true;
    void pendingRoom(signedInUserId, params.buildingId, params.equipoId)
      .then(value => {
        if (active) setPending(value);
      })
      .catch(() => {
        if (active)
          showAppAlert(
            'No se pudo consultar el entorno',
            'Vuelve a abrir el checklist.',
          );
      });
    return () => {
      active = false;
    };
  }, [
    isTechnician,
    room,
    pending,
    signedInUserId,
    visit?.verified,
    params.extraordinaryId,
    params.buildingId,
    params.equipoId,
    schedulePreview.hasSchedule,
    schedulePreview.allowed,
    isSaving,
    showAppAlert,
    mirrorRevision,
  ]);

  const handleSave = useCallback(async () => {
    if (photoInFlight.current || saveInFlight.current) return;
    if (schedulePreview.isLoading) {
      showAppAlert('Validando programación', 'Inténtalo en unos segundos.');
      return;
    }

    if (questions.length === 0) {
      showAppAlert(
        'Checklist sin preguntas',
        'No se puede guardar este checklist porque no tiene preguntas activas.',
      );
      return;
    }

    if (isTechnician && !schedulePreview.hasSchedule) {
      showAppAlert('Checklist sin programación', schedulePreview.message);
      return;
    }

    if (schedulePreview.hasSchedule && !schedulePreview.allowed) {
      showAppAlert('Checklist fuera de programación', schedulePreview.message);
      return;
    }

    if (!validate()) {
      showAppAlert(
        'Faltan datos',
        operationalStatus === 'operativo'
          ? 'Agrega una observación y una foto en cada punto observado.'
          : 'Agregue la foto del equipo.',
      );
      return;
    }

    saveInFlight.current = true;
    let saved = false;
    setIsSaving(true);
    try {
      if (!visit) throw new ChecklistScanExpiredError();
      const verification = await visit.verify();
      if (!verification) return;
      const localUserId =
        signedInUserId ?? (await DatabaseService.getSession())?.user_id;
      const userId =
        localUserId ?? (await supabase.auth.getUser()).data.user?.id;

      if (!userId) {
        showAppAlert('Error', 'No se pudo obtener el usuario actual.');
        return;
      }

      if (isTechnician && !params.extraordinaryId) {
        const required = await pendingRoom(
          userId,
          params.buildingId,
          params.equipoId,
          Boolean(room),
        );
        if (!room && required) {
          setPending(required);
          return;
        }
        if (
          room &&
          (!required ||
            required.id !== room.id ||
            required.version !== room.version)
        ) {
          showAppAlert(
            'El entorno cambió',
            'Vuelve a abrir el checklist.',
            onBack,
          );
          return;
        }
      }
      if (!room) {
        const current = await getAssetChecklistExclusions(params.equipoId);
        if (
          current.size !== excludedAtOpen.current.size ||
          Array.from(current).some(id => !excludedAtOpen.current.has(id))
        ) {
          showAppAlert(
            'Las preguntas cambiaron',
            'Vuelve a abrir el checklist.',
            onBack,
          );
          return;
        }
      }

      let checklistScheduleId: string | null = null;
      let effectiveFrequency = frecuencia;
      let effectivePeriodStart: string | null = null;
      let effectivePeriodEnd: string | null = null;
      let effectiveOccurrencesLimit: number | null = null;
      const submittedDate = new Date();
      const submittedAt = submittedDate.toISOString();

      if (room) {
        if (getLimaDateString(submittedDate) !== visitDate) {
          showAppAlert(
            'Cambió la fecha',
            'Vuelve a abrir el checklist.',
            onBack,
          );
          return;
        }
        effectiveFrequency = 'ENTORNO';
        effectivePeriodStart = effectivePeriodEnd = roomPeriod(
          room.frequency,
          submittedDate,
        );
      } else if (params.extraordinaryId) {
        const assignments = isTechnician
          ? await getLocalExtraordinaryChecklists(userId)
          : [];
        const assignment = assignments.find(
          item =>
            item.id === params.extraordinaryId &&
            item.asset_id === params.equipoId &&
            item.buildingId === params.buildingId &&
            item.equipamentoId === params.equipamentoId,
        );
        const today = getLimaDateString(submittedDate);
        if (
          !assignment ||
          today < assignment.start_date ||
          today > assignment.end_date
        ) {
          showAppAlert(
            'Inspección no disponible',
            'Revisa las fechas o sincroniza los datos.',
          );
          return;
        }
        effectiveFrequency = 'EXTRAORDINARIA';
        effectivePeriodStart = assignment.start_date;
        effectivePeriodEnd = assignment.end_date;
      } else {
        try {
          const scheduleValidation =
            await supabaseChecklistScheduleService.validateChecklistSubmission(
              params.buildingId,
              params.equipamentoId,
              params.equipoId,
              submittedAt,
            );

          if (scheduleValidation.has_schedule) {
            checklistScheduleId = scheduleValidation.schedule_id;
            effectiveFrequency = scheduleValidation.frequency || frecuencia;
            effectivePeriodStart = scheduleValidation.period_start;
            effectivePeriodEnd = scheduleValidation.period_end;
            effectiveOccurrencesLimit = scheduleValidation.occurrences_per_day;

            if (!scheduleValidation.allowed) {
              const timeWindow =
                scheduleValidation.window_start && scheduleValidation.window_end
                  ? `${scheduleValidation.window_start.slice(0, 5)} - ${scheduleValidation.window_end.slice(0, 5)}`
                  : '-';
              const rangeLabel =
                scheduleValidation.period_start && scheduleValidation.period_end
                  ? scheduleValidation.period_start ===
                    scheduleValidation.period_end
                    ? `${formatDateToSpanish(scheduleValidation.period_start)}`
                    : `${formatDateToSpanish(scheduleValidation.period_start)} a ${formatDateToSpanish(scheduleValidation.period_end)}`
                  : '-';

              showAppAlert(
                'Checklist fuera de programación',
                `${scheduleValidation.reason || 'No está permitido registrar el checklist en este momento.'}\nRango: ${rangeLabel}\nHorario: ${timeWindow}`,
              );
              return;
            }
          } else {
            const alreadyExists = await checkAlreadySubmitted();
            if (alreadyExists) {
              const periodStr =
                periodStart === periodEnd
                  ? `para la fecha ${periodStartLabel}`
                  : `para el periodo ${periodStartLabel} a ${periodEndLabel}`;
              showAppAlert(
                'Checklist ya registrado',
                `Este equipo ya tiene checklist ${frecuencia.toLowerCase()} ${periodStr}.`,
              );
              return;
            }
          }
        } catch (scheduleValidationError) {
          console.warn(
            'Schedule validation unavailable, using local checklist validation:',
            scheduleValidationError,
          );
        }

        if (isTechnician && !checklistScheduleId) {
          showAppAlert(
            'Checklist sin programación',
            'El equipo no tiene una programación activa.',
          );
          return;
        }

        if (!checklistScheduleId) {
          const calendarValidation =
            await DatabaseService.validateLocalChecklistWorkingDay(
              getLimaDateString(submittedDate),
            );
          if (!calendarValidation.allowed) {
            showAppAlert(
              'Checklist fuera de programación',
              calendarValidation.reason ||
                'Hoy es un día no laborable según el calendario de checklists.',
            );
            return;
          }
        }
      }

      const fallbackPeriod = getPeriodFromFrequency(effectiveFrequency);
      const schedulePeriod = {
        periodStart: effectivePeriodStart || fallbackPeriod.periodStart,
        periodEnd: effectivePeriodEnd || fallbackPeriod.periodEnd,
      };
      const localCounts =
        room || params.extraordinaryId
          ? []
          : await DatabaseService.getChecklistCountsByEquipo(
              params.buildingId,
              params.equipamentoId,
              effectiveFrequency,
              schedulePeriod.periodStart,
            );
      const existingLocalCount = localCounts
        .filter(item => item.equipo_id === params.equipoId)
        .reduce(
          (acc, item) =>
            acc +
            Number(item.synced_count || 0) +
            Number(item.pending_count || 0) +
            Number(item.conflict_count || 0),
          0,
        );

      if (
        checklistScheduleId &&
        effectiveOccurrencesLimit !== null &&
        existingLocalCount >= effectiveOccurrencesLimit
      ) {
        const periodStr =
          schedulePeriod.periodStart === schedulePeriod.periodEnd
            ? `para la fecha ${formatDateToSpanish(schedulePeriod.periodStart)}`
            : `para el rango ${formatDateToSpanish(schedulePeriod.periodStart)} a ${formatDateToSpanish(schedulePeriod.periodEnd)}`;
        showAppAlert(
          'Checklist ya registrado',
          `Este equipo ya alcanzó el límite ${periodStr}.`,
        );
        return;
      }

      if (!checklistScheduleId && existingLocalCount > 0) {
        const periodStr =
          schedulePeriod.periodStart === schedulePeriod.periodEnd
            ? `para la fecha ${formatDateToSpanish(schedulePeriod.periodStart)}`
            : `para el periodo ${formatDateToSpanish(schedulePeriod.periodStart)} a ${formatDateToSpanish(schedulePeriod.periodEnd)}`;
        showAppAlert(
          'Checklist ya registrado',
          `Este equipo ya tiene checklist ${effectiveFrequency.toLowerCase()} ${periodStr}.`,
        );
        return;
      }

      const uploadedGeneralPhotos = generalPhotoUris.map(buildLocalPhotoRef);
      const uploadedQuestionPhotos: Record<string, StoredPhotoRef[]> = {};
      const offlinePhotos: {
        kind: 'general' | 'question';
        questionId?: string;
        localUri: string;
      }[] = generalPhotoUris.map(uri => ({
        kind: 'general' as const,
        localUri: uri,
      }));

      Object.values(answers).forEach(answer => {
        if (
          operationalStatus !== 'operativo' ||
          answer.status !== false ||
          answer.photoUris.length === 0
        ) {
          return;
        }

        uploadedQuestionPhotos[answer.preguntaId] =
          answer.photoUris.map(buildLocalPhotoRef);
        answer.photoUris.forEach(uri => {
          offlinePhotos.push({
            kind: 'question',
            questionId: answer.preguntaId,
            localUri: uri,
          });
        });
      });

      const respuestasJson = buildChecklistAnswersJson(
        questions,
        answers,
        uploadedQuestionPhotos,
        operationalStatus,
        operationalComment,
        standbyVerified,
      );
      const findingIds = providerFindings
        .filter(finding => finding.asset_id === params.equipoId)
        .map(finding => finding.id);
      if (isTechnician && findingIds.length > 0) {
        respuestasJson.provider_finding_ids = findingIds;
      }
      // Permission may have changed while the camera or QR scanner was open.
      const proof = await visit.confirmSubmission(verification);
      if (!proof) return;
      respuestasJson.verification = room ? { ...proof, location: null } : proof;
      const hasObservation = respuestasJson.resumen.total_observadas > 0;
      const formStartedAt = new Date(startedAtMs).toISOString();
      const firstInteractionAt = firstInteractionAtMsRef.current
        ? new Date(firstInteractionAtMsRef.current).toISOString()
        : null;
      const durationSeconds = Math.max(
        1,
        Math.round((submittedDate.getTime() - startedAtMs) / 1000),
      );
      const clientSubmissionId = generateClientSubmissionId();

      const payload: ChecklistResponseInsert = {
        ...(room ? { room_id: room.id, room_version: room.version } : {}),
        client_submission_id: clientSubmissionId,
        user_created: userId,
        equipamento_id: params.equipamentoId,
        equipamento_nombre: params.equipamentoNombre,
        equipo_id: params.equipoId,
        equipo_codigo: params.equipoCodigo,
        equipo_ubicacion: [
          params.equipoUbicacion,
          params.equipoDetalleUbicacion,
        ]
          .filter(Boolean)
          .join(' - '),
        building_name: params.buildingName,
        frequency: effectiveFrequency,
        period_start: schedulePeriod.periodStart,
        period_end: schedulePeriod.periodEnd,
        respuestas_json: respuestasJson,
        evidencia_general_fotos: uploadedGeneralPhotos,
        total_questions: respuestasJson.resumen.total_preguntas,
        total_ok: respuestasJson.resumen.total_ok,
        total_observed: respuestasJson.resumen.total_observadas,
        total_photos:
          respuestasJson.resumen.total_fotos + uploadedGeneralPhotos.length,
        form_started_at: formStartedAt,
        first_interaction_at: firstInteractionAt,
        submitted_at: submittedAt,
        duration_seconds: durationSeconds,
        interaction_count: interactionCountRef.current,
        checklist_schedule_id: checklistScheduleId,
        extraordinary_assignment_id: params.extraordinaryId,
      };

      await DatabaseService.saveOfflineChecklistResponse({
        cameraDraftKey,
        clientSubmissionId,
        buildingId: params.buildingId,
        equipamentoId: params.equipamentoId,
        equipoId: params.equipoId,
        frequency: effectiveFrequency,
        periodStart: schedulePeriod.periodStart,
        periodEnd: schedulePeriod.periodEnd,
        userCreated: userId,
        payload,
        photos: offlinePhotos,
      });

      saved = true;
      void syncService.triggerSync('checklist-save-local', { pushOnly: true });

      showAppAlert(
        'Checklist guardado',
        hasObservation ? 'Se registraron las observaciones.' : '',
        room ? onRoomSaved : onBack,
      );
    } catch (error) {
      console.error('Error saving checklist response:', error);
      showAppAlert(
        'No se pudo guardar el checklist',
        error instanceof ChecklistScanExpiredError
          ? error.message
          : 'Vuelve a intentarlo.',
      );
    } finally {
      if (!saved) {
        saveInFlight.current = false;
        setIsSaving(false);
      }
    }
  }, [
    answers,
    cameraDraftKey,
    checkAlreadySubmitted,
    startedAtMs,
    visitDate,
    frecuencia,
    generalPhotoUris,
    operationalStatus,
    operationalComment,
    standbyVerified,
    params.buildingName,
    params.buildingId,
    params.equipoCodigo,
    params.equipoDetalleUbicacion,
    params.equipoId,
    params.equipoUbicacion,
    params.equipamentoId,
    params.equipamentoNombre,
    params.extraordinaryId,
    periodEnd,
    periodEndLabel,
    periodStart,
    periodStartLabel,
    questions,
    providerFindings,
    onBack,
    room,
    onRoomSaved,
    schedulePreview.allowed,
    schedulePreview.hasSchedule,
    isTechnician,
    schedulePreview.isLoading,
    schedulePreview.message,
    showAppAlert,
    signedInUserId,
    validate,
    visit,
  ]);

  const renderGeneralPhoto = useCallback(
    ({ item, index }: { item: string; index: number }) => (
      <View style={styles.photoWrap}>
        <Image
          source={{ uri: item }}
          style={styles.photo}
          contentFit="cover"
          transition={100}
        />
        <Pressable
          onPress={() => handleRemoveGeneralPhoto(index)}
          style={({ pressed }) => [
            styles.removePhotoBtn,
            pressed && styles.pressed,
          ]}
          disabled={isSaving}
          accessibilityRole="button">
          <Ionicons name="close-circle" size={20} color="#EF4444" />
        </Pressable>
      </View>
    ),
    [handleRemoveGeneralPhoto, isSaving],
  );

  const renderQuestionItem = useCallback(
    ({ item, index }: { item: PreguntaEquipamento; index: number }) => {
      const answer = answers[item.id];
      if (!answer) {
        return null;
      }

      return (
        <ChecklistQuestionRow
          question={item}
          index={index}
          answer={answer}
          error={errors[item.id]}
          disabled={isSaving}
          onStatusChange={handleStatusChange}
          onObservationChange={handleObservationChange}
          onAddPhoto={handleAddQuestionPhoto}
          onRemovePhoto={handleRemovePhoto}
        />
      );
    },
    [
      answers,
      errors,
      isSaving,
      handleStatusChange,
      handleObservationChange,
      handleAddQuestionPhoto,
      handleRemovePhoto,
    ],
  );

  const handleOpenSchedule = useCallback(() => {
    router.push({
      pathname: '/checklist/schedule',
      params: {
        buildingId: params.buildingId,
        buildingName: params.buildingName,
        equipamentoId: params.equipamentoId,
        equipamentoNombre: params.equipamentoNombre,
      },
    });
  }, [
    params.buildingId,
    params.buildingName,
    params.equipamentoId,
    params.equipamentoNombre,
    router,
  ]);

  const saveBlockedReason = useMemo(() => {
    if (visit?.checkingLocation) return 'Verificando permiso…';
    if (isAttachingPhoto) return 'Adjuntando la foto al checklist…';

    if (schedulePreview.isLoading) {
      return 'Verificando horario…';
    }

    if (questions.length === 0) {
      return 'No se puede guardar porque este checklist no tiene preguntas activas.';
    }

    if (isTechnician && !schedulePreview.hasSchedule) {
      return schedulePreview.message;
    }

    if (schedulePreview.hasSchedule && !schedulePreview.allowed) {
      return (
        schedulePreview.message ||
        'No se puede guardar porque la programación actual lo restringe.'
      );
    }

    return null;
  }, [
    isAttachingPhoto,
    visit?.checkingLocation,
    questions.length,
    schedulePreview.allowed,
    schedulePreview.hasSchedule,
    isTechnician,
    schedulePreview.isLoading,
    schedulePreview.message,
  ]);

  const listHeader = useMemo(
    () => (
      <>
        {providerFindings.map(finding => (
          <View key={finding.id} style={styles.operationalStatusCard}>
            <Text style={styles.generalPhotoTitle}>
              Inoperatividad reportada por el proveedor
            </Text>
            <Text style={styles.generalPhotoSubtitle}>{finding.note}</Text>
            <Text style={styles.generalPhotoSubtitle}>
              Comprueba el estado del activo y registra lo que observaste.
            </Text>
          </View>
        ))}
        {!room && (
          <View style={styles.operationalStatusCard}>
            <Text style={styles.generalPhotoTitle}>Estado del equipo</Text>
            <Text style={styles.generalPhotoSubtitle}>
              Selecciona el estado actual.
            </Text>

            <View style={styles.operationalStatusOptions}>
              {(
                [
                  ['operativo', 'Operativo'],
                  ['stand_by', 'Stand by'],
                  ['inoperativo', 'Inoperativo'],
                ] as const
              ).map(([value, label]) => {
                const isSelected = operationalStatus === value;

                return (
                  <Pressable
                    key={value}
                    onPress={() => handleOperationalStatusChange(value)}
                    style={({ pressed }) => [
                      styles.operationalStatusOption,
                      isSelected && styles.operationalStatusOptionActive,
                      pressed && styles.pressed,
                    ]}
                    disabled={isSaving}
                    accessibilityRole="button">
                    <Text
                      style={[
                        styles.operationalStatusOptionText,
                        isSelected && styles.operationalStatusOptionTextActive,
                      ]}>
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {operationalStatus === 'stand_by' && (
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{
                  checked: standbyVerified,
                  disabled: isSaving,
                }}
                disabled={isSaving}
                onPress={() => {
                  registerInteraction();
                  setStandbyVerified(value => !value);
                }}
                style={styles.reserveCheck}>
                <Ionicons
                  name={standbyVerified ? 'checkbox' : 'square-outline'}
                  color={standbyVerified ? '#0891B2' : '#64748B'}
                  size={23}
                />
                <Text style={styles.reserveLabel}>
                  Verifiqué que el equipo puede entrar en servicio
                </Text>
              </Pressable>
            )}

            {operationalStatus === 'inoperativo' ? (
              <View style={styles.operationalCommentWrap}>
                <Text style={styles.generalPhotoTitle}>
                  Comentario de inoperatividad (opcional)
                </Text>
                <Text style={styles.generalPhotoSubtitle}>
                  Agregue un detalle adicional aparte de la foto del equipo.
                </Text>
                <TextInput
                  value={operationalComment}
                  onChangeText={handleOperationalCommentChange}
                  placeholder="Escriba el motivo o detalle observado"
                  placeholderTextColor="#94A3B8"
                  style={styles.operationalCommentInput}
                  multiline
                  editable={!isSaving}
                  textAlignVertical="top"
                />
              </View>
            ) : null}
          </View>
        )}

        <View style={styles.generalPhotoCard}>
          <Text style={styles.generalPhotoTitle}>
            {operationalStatus === 'operativo'
              ? 'Foto general (obligatoria)'
              : 'Foto del equipo (obligatoria)'}
          </Text>
          <Text style={styles.generalPhotoSubtitle}>
            {operationalStatus === 'operativo'
              ? room
                ? 'Incluye una vista general del entorno.'
                : 'Sirve como evidencia global del estado del equipo.'
              : 'Sirve como evidencia del estado seleccionado.'}
          </Text>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.photosRow}>
            {generalPhotoUris.map((uri, index) => (
              <View key={`${uri}_${index}`}>
                {renderGeneralPhoto({ item: uri, index })}
              </View>
            ))}

            <Pressable
              onPress={handleAddGeneralPhoto}
              style={({ pressed }) => [
                styles.addPhotoBtn,
                pressed && styles.pressed,
              ]}
              disabled={isSaving}
              accessibilityRole="button">
              <Ionicons name="camera-outline" size={22} color="#475569" />
              <Text style={styles.addPhotoText}>Agregar foto</Text>
            </Pressable>
          </ScrollView>

          {generalPhotoError ? (
            <Text style={styles.errorText}>{generalPhotoError}</Text>
          ) : null}
        </View>
      </>
    ),
    [
      generalPhotoError,
      generalPhotoUris,
      handleAddGeneralPhoto,
      handleOperationalCommentChange,
      handleOperationalStatusChange,
      isSaving,
      operationalComment,
      standbyVerified,
      operationalStatus,
      providerFindings,
      registerInteraction,
      renderGeneralPhoto,
      room,
    ],
  );

  if (pending && !room) {
    return (
      <ChecklistFormScreenContent
        key={pending.id}
        params={params}
        room={pending}
        onBack={onBack}
        onRoomSaved={finishRoom}
      />
    );
  }

  if (isLoading) {
    return (
      <View style={styles.loaderWrap}>
        <ActivityIndicator size="large" color="#0891B2" />
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <Pressable
          onPress={onBack}
          style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}
          accessibilityRole="button">
          <Text style={styles.backBtnText}>Volver</Text>
        </Pressable>
        <View style={styles.headerTitleRow}>
          <Text style={styles.title}>
            {room?.name || params.equipoCodigo || 'Checklist'}
          </Text>
        </View>
        <Text style={styles.subtitle}>
          {room ? params.equipoCodigo : params.equipamentoNombre || '-'} -{' '}
          {room?.frequency || schedulePreview.frequency || frecuencia}
          {room
            ? ' · ' + formatDateToSpanish(roomPeriod(room.frequency))
            : headerPeriodLabel
              ? ` (${headerPeriodLabel})`
              : ''}
        </Text>
      </View>

      <View
        style={[
          styles.scheduleCard,
          schedulePreview.hasSchedule
            ? schedulePreview.allowed
              ? styles.scheduleCardAllowed
              : styles.scheduleCardBlocked
            : styles.scheduleCardNoSchedule,
        ]}>
        <ChecklistVisitStatus />
        <Text style={styles.scheduleTitle}>
          {room
            ? covered
              ? 'Entorno ya registrado'
              : 'Entorno compartido'
            : params.extraordinaryId
              ? 'Checklist extraordinario'
              : schedulePreview.hasSchedule
                ? schedulePreview.allowed
                  ? 'Programación activa'
                  : 'Programación restringida'
                : 'Sin programación'}
        </Text>
        <Text style={styles.scheduleText}>
          {schedulePreview.isLoading
            ? 'Validando programación...'
            : room && schedulePreview.allowed
              ? covered
                ? 'Si guardas, se conservará como evidencia adicional.'
                : 'Luego continúa con el activo.'
              : schedulePreview.message}
        </Text>
        {covered && room && (
          <Pressable
            disabled={isSaving || isAttachingPhoto}
            accessibilityRole="button"
            onPress={onRoomSaved}
            style={styles.scheduleActionBtn}>
            <Text style={styles.scheduleActionText}>
              Continuar con el activo
            </Text>
          </Pressable>
        )}
        {!params.extraordinaryId &&
        (!schedulePreview.allowed || !schedulePreview.hasSchedule) ? (
          <Pressable
            onPress={handleOpenSchedule}
            style={({ pressed }) => [
              styles.scheduleActionBtn,
              pressed && styles.pressed,
            ]}
            accessibilityRole="button">
            <Text style={styles.scheduleActionText}>
              {canScheduleChecklists
                ? schedulePreview.hasSchedule
                  ? 'Ajustar programación'
                  : 'Crear programación'
                : 'Ver programación'}
            </Text>
          </Pressable>
        ) : null}
      </View>

      <FlatList
        data={visibleQuestions}
        keyExtractor={item => item.id}
        renderItem={renderQuestionItem}
        contentContainerStyle={styles.content}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={
          operationalStatus === 'operativo' ? (
            <View style={styles.emptyState}>
              <Text style={styles.emptyStateText}>
                No hay preguntas activas para este tipo de equipo.
              </Text>
            </View>
          ) : undefined
        }
        ListFooterComponent={<View style={styles.listFooterSpace} />}
        showsVerticalScrollIndicator={false}
        initialNumToRender={8}
        maxToRenderPerBatch={8}
        windowSize={7}
        removeClippedSubviews={Platform.OS === 'android'}
      />

      <View style={styles.footer}>
        <Pressable
          style={[
            styles.saveBtn,
            (isSaving || saveBlockedReason !== null) && styles.saveBtnDisabled,
          ]}
          disabled={isSaving || saveBlockedReason !== null}
          onPress={visit?.requestLocation ? enableLocation : handleSave}
          accessibilityRole="button">
          <Text style={styles.saveBtnText}>
            {isSaving
              ? 'Guardando...'
              : visit?.requestLocation
                ? 'Habilitar ubicación'
                : 'Guardar checklist'}
          </Text>
        </Pressable>
        {visit?.requestLocation && !saveBlockedReason && (
          <Text style={styles.saveBlockedText}>
            Se requiere el permiso de ubicación para enviar este checklist.
          </Text>
        )}
        {saveBlockedReason ? (
          <Text style={styles.saveBlockedText}>{saveBlockedReason}</Text>
        ) : null}
      </View>

      <CameraSourceSheet
        visible={isCameraSheetVisible}
        onTakePhoto={() => {
          void handleTakePhoto();
        }}
        onClose={handleCloseCameraSheet}
      />

      <AppAlertModal
        visible={alertState.visible}
        title={alertState.title}
        message={alertState.message}
        onClose={closeAppAlert}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F3F4F6',
  },
  loaderWrap: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#F3F4F6',
  },
  header: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 10,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
  },
  backBtn: {
    alignSelf: 'flex-start',
    paddingVertical: 6,
  },
  backBtnText: {
    color: '#0369A1',
    fontSize: 14,
    fontWeight: '600',
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
    color: '#0F172A',
    flex: 1,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  subtitle: {
    marginTop: 5,
    fontSize: 12,
    color: '#64748B',
  },
  scheduleCard: {
    marginHorizontal: 16,
    marginTop: 10,
    marginBottom: 2,
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
  },
  scheduleCardAllowed: {
    borderColor: '#86EFAC',
    backgroundColor: '#F0FDF4',
  },
  scheduleCardBlocked: {
    borderColor: '#FECACA',
    backgroundColor: '#FEF2F2',
  },
  scheduleCardNoSchedule: {
    borderColor: '#FDE68A',
    backgroundColor: '#FFFBEB',
  },
  scheduleTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0F172A',
    marginBottom: 4,
  },
  scheduleText: {
    fontSize: 12,
    color: '#334155',
    lineHeight: 17,
  },
  scheduleActionBtn: {
    marginTop: 8,
    alignSelf: 'flex-start',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  scheduleActionText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0F766E',
  },
  content: {
    padding: 16,
    paddingBottom: 24,
  },
  listFooterSpace: {
    height: 8,
  },
  emptyState: {
    backgroundColor: '#fff',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    padding: 14,
    marginBottom: 12,
  },
  emptyStateText: {
    color: '#64748B',
    fontSize: 14,
  },
  generalPhotoCard: {
    backgroundColor: '#fff',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    padding: 14,
    marginBottom: 12,
  },
  operationalStatusCard: {
    backgroundColor: '#fff',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    padding: 14,
    marginBottom: 12,
  },
  reserveCheck: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 48,
    gap: 10,
    marginTop: 8,
  },
  reserveLabel: {
    flex: 1,
    fontSize: 14,
    lineHeight: 20,
    color: '#334155',
    fontWeight: '600',
  },
  operationalStatusOptions: {
    flexDirection: 'row',
    gap: 8,
  },
  operationalStatusOption: {
    flex: 1,
    minHeight: 42,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  operationalStatusOptionActive: {
    borderColor: '#0891B2',
    backgroundColor: '#ECFEFF',
  },
  operationalStatusOptionText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#475569',
    textAlign: 'center',
  },
  operationalStatusOptionTextActive: {
    color: '#0E7490',
  },
  operationalStatusHint: {
    marginTop: 10,
    fontSize: 12,
    color: '#475569',
    lineHeight: 17,
  },
  operationalCommentWrap: {
    marginTop: 12,
  },
  operationalCommentInput: {
    minHeight: 86,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    backgroundColor: '#F8FAFC',
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#0F172A',
  },
  generalPhotoTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0F172A',
  },
  generalPhotoSubtitle: {
    marginTop: 2,
    marginBottom: 10,
    fontSize: 12,
    color: '#64748B',
  },
  photosRow: {
    alignItems: 'center',
    gap: 10,
  },
  photoWrap: {
    position: 'relative',
  },
  photo: {
    width: 72,
    height: 72,
    borderRadius: 8,
    backgroundColor: '#E5E7EB',
  },
  removePhotoBtn: {
    position: 'absolute',
    top: -6,
    right: -6,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
  },
  addPhotoBtn: {
    width: 92,
    height: 72,
    borderRadius: 8,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#CBD5E1',
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  addPhotoText: {
    fontSize: 12,
    color: '#475569',
    fontWeight: '600',
  },
  errorText: {
    fontSize: 12,
    color: '#EF4444',
    marginTop: 8,
  },
  footer: {
    padding: 16,
    backgroundColor: '#fff',
    borderTopWidth: 1,
    borderTopColor: '#E5E7EB',
  },
  saveBtn: {
    backgroundColor: '#0891B2',
    borderRadius: 10,
    height: 48,
    justifyContent: 'center',
    alignItems: 'center',
  },
  saveBtnDisabled: {
    backgroundColor: '#93C5FD',
  },
  saveBtnText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
  },
  saveBlockedText: {
    marginTop: 8,
    fontSize: 12,
    color: '#B91C1C',
    lineHeight: 17,
  },
  pressed: {
    opacity: 0.82,
  },
});
