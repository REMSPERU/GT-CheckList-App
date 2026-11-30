import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  FlatList,
  ActivityIndicator,
  RefreshControl,
  Alert,
  Platform,
} from 'react-native';
import { Ionicons, MaterialIcons } from '@expo/vector-icons';
import { useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import MaintenanceHeader from '@/components/maintenance-header';
import PDFReportModal from '@/components/pdf-report-modal';
import { ReportTypeModal } from '@/components/ReportTypeModal';
import { useMaintenanceByProperty } from '@/hooks/use-maintenance';
import { MaintenanceStatusEnum } from '@/types/api';
import { supabase } from '@/lib/supabase';
import { DatabaseService } from '@/services/db';
import { getSessionNotes } from '@/services/supabase-session-notes.service';
import { translateUbicacion } from '@/types/inventory';
import {
  pdfReportService as newPdfReportService,
  ReportType,
  MaintenanceSessionReport,
} from '@/services/pdf-report';

interface SessionHistoryItem {
  date: string;
  displayDate: string;
  total: number;
  completed: number;
  codigo?: string;
  type?: string;
  equipmentType?: string;
}

interface SessionCardProps {
  session: SessionHistoryItem;
  onShowReportOptions: (session: SessionHistoryItem) => void;
}

interface PropertyReportContext {
  name: string;
  address: string;
  imageUrl: string | null;
  code: string;
  city: string;
}

interface ReportInstrument {
  id: string;
  instrumento: string;
  marca: string;
  modelo: string;
  serie: string;
}

async function resolvePropertyReportContext(
  propertyId: string,
  fallbackName?: string,
): Promise<PropertyReportContext> {
  const fallback: PropertyReportContext = {
    name: fallbackName || 'Propiedad',
    address: 'Dirección no registrada',
    imageUrl: null,
    code: '',
    city: '',
  };

  let contextFromLocal: PropertyReportContext | null = null;

  try {
    const localProperties =
      (await DatabaseService.getLocalProperties()) as any[];
    const localProperty = localProperties.find(item => item.id === propertyId);

    if (localProperty) {
      contextFromLocal = {
        name: localProperty.name || fallback.name,
        address: localProperty.address || fallback.address,
        imageUrl: localProperty.image_url || null,
        code: localProperty.code || '',
        city: localProperty.city || '',
      };
    }
  } catch (error) {
    console.log(
      'No se pudo obtener la propiedad local para el reporte:',
      error,
    );
  }

  try {
    const { data, error } = await supabase
      .from('properties')
      .select('name, address, image_url, code, city')
      .eq('id', propertyId)
      .maybeSingle();

    if (!error && data) {
      return {
        name: data.name || contextFromLocal?.name || fallback.name,
        address: data.address || contextFromLocal?.address || fallback.address,
        imageUrl: data.image_url || contextFromLocal?.imageUrl || null,
        code: data.code || contextFromLocal?.code || '',
        city: data.city || contextFromLocal?.city || '',
      };
    }
  } catch (error) {
    console.log(
      'No se pudo obtener la propiedad remota para el reporte, usando espejo local:',
      error,
    );
  }

  return contextFromLocal || fallback;
}

const SessionCard = React.memo(function SessionCard({
  session,
  onShowReportOptions,
}: SessionCardProps) {
  const isComplete = session.completed === session.total && session.total > 0;

  const handleShowReport = useCallback(() => {
    onShowReportOptions(session);
  }, [onShowReportOptions, session]);

  return (
    <View style={styles.sessionCard}>
      <View style={styles.cardHeader}>
        <View style={styles.dateRow}>
          <Ionicons name="calendar-outline" size={20} color="#06B6D4" />
          <Text style={styles.dateText}>{session.displayDate}</Text>
        </View>
        {session.codigo && (
          <Text style={styles.codigoMainText}>{session.codigo}</Text>
        )}
      </View>

      <View style={styles.statsRow}>
        <View style={styles.statItem}>
          <Text style={styles.statLabel}>Equipos</Text>
          <Text style={styles.statValue}>{session.total}</Text>
        </View>
        <View style={styles.statItem}>
          <Text style={styles.statLabel}>Completados</Text>
          <Text
            style={[
              styles.statValue,
              { color: isComplete ? '#10B981' : '#F59E0B' },
            ]}>
            {session.completed}
          </Text>
        </View>
      </View>

      {isComplete ? (
        <Pressable
          style={({ pressed }) => [
            styles.reportButton,
            pressed && styles.pressed,
          ]}
          onPress={handleShowReport}
          accessibilityRole="button">
          <Ionicons name="document-text-outline" size={20} color="#fff" />
          <Text style={styles.reportButtonText}>Generar Informe</Text>
        </Pressable>
      ) : (
        <View style={styles.pendingBadge}>
          <Text style={styles.pendingText}>Mantenimiento en Progreso</Text>
        </View>
      )}
    </View>
  );
});

export default function SessionHistoryScreen() {
  const { propertyId, propertyName, equipmentType } = useLocalSearchParams<{
    propertyId: string;
    propertyName?: string;
    equipmentType?: string;
  }>();

  // PDF Report State
  const [pdfModalVisible, setPdfModalVisible] = useState(false);
  const [pdfUri, setPdfUri] = useState<string | null>(null);
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const [generationProgress, setGenerationProgress] = useState('');
  const [reportSummary, setReportSummary] = useState<{
    propertyName: string;
    sessionDate: string;
    totalEquipments: number;
    totalOk: number;
    totalIssues: number;
  } | null>(null);
  const [pdfModalTitle, setPdfModalTitle] = useState('');

  // Report Type Selection State
  const [reportTypeModalVisible, setReportTypeModalVisible] = useState(false);
  const [selectedSession, setSelectedSession] =
    useState<SessionHistoryItem | null>(null);
  const activeGenerationIdRef = useRef(0);

  // Fetch Data (reusing maintenance hook)
  const {
    data: maintenanceData = [],
    isLoading,
    refetch,
    isRefetching,
  } = useMaintenanceByProperty(propertyId);

  // Group maintenances by date - filtering ONLY COMPLETED sessions (or partially completed)
  const { sessions, sessionMaintenancesByDate } = useMemo(() => {
    const grouped: Record<string, SessionHistoryItem> = {};
    const maintenancesByDate: Record<string, any[]> = {};

    maintenanceData.forEach((item: any) => {
      // 1. Filter by Equipment Type if provided
      const itemEquipType = item.equipos?.equipamentos?.nombre;
      if (equipmentType) {
        // Simple check: does the item's equipment type match the requested filter?
        // We'll use startWith or includes for safety.
        // e.g. "Tableros Eléctricos" vs "Luces de Emergencia"
        if (
          !itemEquipType ||
          !itemEquipType.toLowerCase().includes(equipmentType.toLowerCase())
        ) {
          return;
        }
      }

      // Only interested in items that are part of a history (usually means they are done or started)
      // But user asked for "completed" sessions mainly. Let's include everything for history,
      // but only allow report generation if completed.
      const dateKey = item.dia_programado;
      if (!dateKey) return;

      if (!grouped[dateKey]) {
        let dateObj: Date;
        if (typeof dateKey === 'string' && dateKey.includes('T')) {
          dateObj = new Date(dateKey);
        } else {
          dateObj = new Date(dateKey + 'T12:00:00');
        }

        let displayDate: string;
        if (isNaN(dateObj.getTime())) {
          displayDate = dateKey;
        } else {
          const formatted = dateObj.toLocaleDateString('es-PE', {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
            year: 'numeric',
          });
          displayDate = formatted.charAt(0).toUpperCase() + formatted.slice(1);
        }

        grouped[dateKey] = {
          date: dateKey,
          displayDate,
          total: 0,
          completed: 0,
          codigo: item.codigo,
          type: item.tipo_mantenimiento || 'Preventivo',
          equipmentType: itemEquipType || 'Desconocido',
        };

        maintenancesByDate[dateKey] = [];
      }

      grouped[dateKey].total++;
      maintenancesByDate[dateKey].push(item);

      if (item.estatus === MaintenanceStatusEnum.FINALIZADO) {
        grouped[dateKey].completed++;
      }
    });

    // Filter to show only sessions that have at least one completed item or are fully done?
    // User requested: "donde esten los mantenimientos ya realizados" (maintenances already done).
    // Let's filter sessions where at least one item is completed, or maybe where ALL are completed?
    // "para lo de informe deben estar todos completados" -> For report, ALL MUST BE COMPLETED.
    // So for the LIST, I'll show all, but disable report button if not complete.

    return {
      sessions: Object.values(grouped).sort(
        (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
      ),
      sessionMaintenancesByDate: maintenancesByDate,
    };
  }, [maintenanceData, equipmentType]);

  const handleShowReportOptions = useCallback((session: SessionHistoryItem) => {
    setSelectedSession(session);
    setReportTypeModalVisible(true);
  }, []);

  const handleReportTypeSelect = async (type: ReportType) => {
    if (!selectedSession) return;

    const generationId = activeGenerationIdRef.current + 1;
    activeGenerationIdRef.current = generationId;
    const isActiveGeneration = () =>
      activeGenerationIdRef.current === generationId;

    setReportTypeModalVisible(false);
    setPdfModalVisible(true);
    setIsGeneratingPdf(true);
    setPdfUri(null);

    let title = '';
    let progress = '';

    switch (type) {
      case ReportType.TECHNICAL:
        title = 'Informe Técnico';
        progress = 'Generando informe técnico...';
        break;
      case ReportType.PAT:
        title = 'Informe Técnico SPAT';
        progress = 'Generando informe técnico de pozo a tierra...';
        break;
      case ReportType.PROTOCOL:
        title = 'Protocolo de Mantenimiento';
        progress = 'Generando protocolo...';
        break;
      case ReportType.OPERABILITY:
        title = 'Certificado de Operatividad';
        progress = 'Generando certificado...';
        break;
    }

    setPdfModalTitle(title);
    setGenerationProgress(progress);

    try {
      const selectedMaintenances = selectedSession
        ? sessionMaintenancesByDate[selectedSession.date] || []
        : [];

      const isPATReport = type === ReportType.PAT;
      const normalizePhotoUrl = (photo: any): string | undefined => {
        if (!photo) return undefined;
        if (typeof photo === 'string') return photo;
        if (typeof photo === 'object') {
          return photo.url || photo.uri || photo.remote_url || undefined;
        }
        return undefined;
      };

      const normalizeSelectedInstruments = (
        source: unknown,
      ): ReportInstrument[] => {
        if (!Array.isArray(source)) return [];

        return source
          .map(item => {
            const raw = item as Partial<ReportInstrument>;
            const id = typeof raw.id === 'string' ? raw.id.trim() : '';
            const instrumento =
              typeof raw.instrumento === 'string' ? raw.instrumento.trim() : '';
            const marca = typeof raw.marca === 'string' ? raw.marca.trim() : '';
            const modelo =
              typeof raw.modelo === 'string' ? raw.modelo.trim() : '';
            const serie = typeof raw.serie === 'string' ? raw.serie.trim() : '';

            if (!instrumento) {
              return null;
            }

            return {
              id: id || `${instrumento}-${serie || modelo || 'sin-id'}`,
              instrumento,
              marca,
              modelo,
              serie,
            };
          })
          .filter((item): item is ReportInstrument => item !== null);
      };

      const normalizeItemObservations = (
        source: unknown,
      ): Record<string, { note: string; photoUrl?: string }> | undefined => {
        if (!source || typeof source !== 'object' || Array.isArray(source)) {
          return undefined;
        }

        const entries = Object.entries(source as Record<string, any>)
          .map(([key, value]) => {
            if (!value || typeof value !== 'object') {
              return null;
            }

            const note =
              typeof value.note === 'string'
                ? value.note.trim()
                : typeof value.observation === 'string'
                  ? value.observation.trim()
                  : '';

            const photoUrl = normalizePhotoUrl(
              value.photoUrl || value.photoUri || value.photo,
            );

            if (!note && !photoUrl) {
              return null;
            }

            return [
              key,
              {
                note: note || 'Sin observación registrada',
                ...(photoUrl ? { photoUrl } : {}),
              },
            ] as const;
          })
          .filter(
            (
              item,
            ): item is readonly [string, { note: string; photoUrl?: string }] =>
              item !== null,
          );

        if (entries.length === 0) {
          return undefined;
        }

        return Object.fromEntries(entries);
      };

      const maintenanceIds = selectedMaintenances
        .filter((m: any) => m.estatus === MaintenanceStatusEnum.FINALIZADO)
        .map((m: any) => m.id);

      if (maintenanceIds.length === 0) {
        Alert.alert(
          'Sin datos',
          'No hay mantenimientos finalizados para generar el informe.',
        );
        if (isActiveGeneration()) {
          setPdfModalVisible(false);
          setIsGeneratingPdf(false);
        }
        return;
      }

      setGenerationProgress('Cargando detalles de mantenimiento...');

      const { data: responses, error } = await supabase
        .from('maintenance_response')
        .select(
          `
          id,
          id_mantenimiento,
          detail_maintenance,
          protocol,
          date_created,
          user:user_created (
            first_name,
            last_name
          )
        `,
        )
        .in('id_mantenimiento', maintenanceIds);

      if (error) throw error;

      if (!isActiveGeneration()) {
        return;
      }

      setGenerationProgress('Procesando datos del informe...');

      const propertyContext = await resolvePropertyReportContext(
        propertyId,
        typeof propertyName === 'string' ? propertyName : undefined,
      );
      const sessionNotes = await getSessionNotes(
        propertyId,
        selectedSession.date,
      )
        .then(notes => notes)
        .catch(error => {
          console.log(
            'No se pudieron cargar notas de sesión para el informe:',
            error,
          );
          return null;
        });

      const equipments: any[] = [];
      const patInstrumentsMap = new Map<string, ReportInstrument>();
      const electricalInstrumentsMap = new Map<string, ReportInstrument>();
      let totalOkItems = 0;
      let totalIssueItems = 0;
      let sessionRecommendations = '';
      let sessionConclusions = '';

      for (const maint of selectedMaintenances.filter(
        (m: any) => m.estatus === MaintenanceStatusEnum.FINALIZADO,
      )) {
        const response = responses?.find(
          (r: any) => r.id_mantenimiento === maint.id,
        );
        const detail = response?.detail_maintenance || {};

        if (
          isPATReport &&
          (detail.type === 'grounding_well_checklist' ||
            detail.preMeasurement !== undefined ||
            detail.postMeasurement !== undefined)
        ) {
          const executionStatus =
            detail.executionStatus === 'reprogrammed'
              ? 'reprogrammed'
              : 'completed';
          const reprogramComment =
            typeof detail.reprogramComment === 'string'
              ? detail.reprogramComment
              : '';
          const isReprogrammed = executionStatus === 'reprogrammed';

          const checklistKeys = ['hasSignage', 'connectorsOk', 'hasAccess'];
          const checklistItems = checklistKeys.map(key => ({
            key,
            item: detail[key] || { value: true, observation: '', photo: null },
          }));
          const selectedInstruments = normalizeSelectedInstruments(
            detail.selectedInstruments,
          );

          selectedInstruments.forEach(instrument => {
            const dedupeKey =
              instrument.id || `${instrument.instrumento}-${instrument.serie}`;
            if (!patInstrumentsMap.has(dedupeKey)) {
              patInstrumentsMap.set(dedupeKey, instrument);
            }
          });

          if (!isReprogrammed) {
            totalOkItems += checklistItems.filter(
              entry => entry.item.value,
            ).length;
            totalIssueItems += checklistItems.filter(
              entry => !entry.item.value,
            ).length;
          }

          const prePhotos: { url: string; caption?: string }[] = [];
          const thermoPhotos: { url: string; caption?: string }[] = [];
          const postPhotos: { url: string; caption?: string }[] = [];

          const preMeasurementPhoto = normalizePhotoUrl(
            detail.preMeasurementPhoto,
          );
          const reprogramPhoto = normalizePhotoUrl(detail.reprogramPhoto);
          const greasePhoto = normalizePhotoUrl(detail.greaseApplicationPhoto);
          const thorGelPhoto = normalizePhotoUrl(detail.thorGelPhoto);
          const postMeasurementPhoto = normalizePhotoUrl(
            detail.postMeasurementPhoto,
          );
          const lidStatusPhoto = normalizePhotoUrl(detail.lidStatusPhoto);

          if (preMeasurementPhoto) {
            thermoPhotos.push({
              url: preMeasurementPhoto,
              caption: 'preMeasurement',
            });
          }
          if (greasePhoto) {
            postPhotos.push({ url: greasePhoto, caption: 'greaseApplication' });
          }
          if (thorGelPhoto) {
            postPhotos.push({ url: thorGelPhoto, caption: 'thorGel' });
          }
          if (postMeasurementPhoto) {
            thermoPhotos.push({
              url: postMeasurementPhoto,
              caption: 'postMeasurement',
            });
          }
          if (lidStatusPhoto) {
            prePhotos.push({ url: lidStatusPhoto, caption: 'lidStatus' });
          }

          checklistItems.forEach(({ key, item }) => {
            const photoUrl = normalizePhotoUrl(item.photo);
            if (photoUrl) {
              prePhotos.push({ url: photoUrl, caption: key });
            }
          });

          equipments.push({
            code: maint.equipos?.codigo || 'N/A',
            label: maint.equipos?.nombre || maint.equipos?.codigo || 'N/A',
            type: 'POZO A TIERRA',
            model: 'N/A',
            location: translateUbicacion(maint.equipos?.ubicacion),
            detalle_ubicacion: maint.equipos?.detalle_ubicacion || '',
            voltage: detail.preMeasurement || undefined,
            amperage: detail.postMeasurement || undefined,
            cableSize: undefined,
            circuits: checklistItems.length,
            prePhotos,
            thermoPhotos,
            postPhotos,
            observations: detail.generalObservation || '',
            itemObservations: {
              lidStatus: {
                note:
                  detail.lidStatus === 'bad'
                    ? detail.lidStatusObservation || 'Tapa en mal estado'
                    : 'Tapa en buen estado',
                photoUrl: lidStatusPhoto,
              },
              hasSignage: {
                note:
                  detail.hasSignage?.observation ||
                  (detail.hasSignage?.value
                    ? 'Conforme'
                    : 'Sin observación registrada'),
                photoUrl: normalizePhotoUrl(detail.hasSignage?.photo),
              },
              connectorsOk: {
                note:
                  detail.connectorsOk?.observation ||
                  (detail.connectorsOk?.value
                    ? 'Conforme'
                    : 'Sin observación registrada'),
                photoUrl: normalizePhotoUrl(detail.connectorsOk?.photo),
              },
              hasAccess: {
                note:
                  detail.hasAccess?.observation ||
                  (detail.hasAccess?.value
                    ? 'Conforme'
                    : 'Sin observación registrada'),
                photoUrl: normalizePhotoUrl(detail.hasAccess?.photo),
              },
            },
            protocol: {
              hasSignage: detail.hasSignage?.value ?? true,
              connectorsOk: detail.connectorsOk?.value ?? true,
              hasAccess: detail.hasAccess?.value ?? true,
            },
            patData: {
              executionStatus,
              reprogramComment,
              reprogramPhoto,
              selectedInstruments,
              maintenanceType: detail.maintenanceType || null,
              preMeasurement: detail.preMeasurement || '',
              preMeasurementPhoto,
              greaseApplicationPhoto: greasePhoto,
              thorGelPhoto,
              postMeasurement: detail.postMeasurement || '',
              postMeasurementPhoto,
              generalObservation: detail.generalObservation || '',
              lidStatus: detail.lidStatus || null,
              lidStatusObservation: detail.lidStatusObservation || '',
              lidStatusPhoto,
              hasSignage: detail.hasSignage || {
                value: true,
                observation: '',
                photo: null,
              },
              connectorsOk: detail.connectorsOk || {
                value: true,
                observation: '',
                photo: null,
              },
              hasAccess: detail.hasAccess || {
                value: true,
                observation: '',
                photo: null,
              },
            },
          });

          continue;
        }

        const checklist = detail.checklist || {};
        totalOkItems += Object.values(checklist).filter(
          (v: any) => v === true,
        ).length;
        totalIssueItems += Object.values(checklist).filter(
          (v: any) => v === false,
        ).length;

        if (
          !sessionRecommendations &&
          typeof detail.recommendations === 'string' &&
          detail.recommendations.trim().length > 0
        ) {
          sessionRecommendations = detail.recommendations.trim();
        }

        if (
          !sessionConclusions &&
          typeof detail.conclusions === 'string' &&
          detail.conclusions.trim().length > 0
        ) {
          sessionConclusions = detail.conclusions.trim();
        }

        const selectedInstruments = normalizeSelectedInstruments(
          detail.selectedInstruments,
        );
        selectedInstruments.forEach(instrument => {
          const dedupeKey =
            instrument.id || `${instrument.instrumento}-${instrument.serie}`;
          if (!electricalInstrumentsMap.has(dedupeKey)) {
            electricalInstrumentsMap.set(dedupeKey, instrument);
          }
        });

        const firstMeasurement = detail.measurements
          ? (Object.values(detail.measurements).find((measurement: any) => {
              return (
                measurement &&
                typeof measurement === 'object' &&
                (measurement.voltage ||
                  measurement.amperage ||
                  measurement.cableDiameter)
              );
            }) as any) || null
          : null;

        const normalizedItemObservations = normalizeItemObservations(
          detail.itemObservations,
        );

        const panelType =
          maint.equipos?.equipment_detail?.detalle_tecnico?.tipo_tablero ||
          maint.tipo_mantenimiento ||
          'Preventivo';

        equipments.push({
          code: maint.equipos?.codigo || 'N/A',
          label: maint.equipos?.nombre || maint.equipos?.codigo || 'N/A',
          type: panelType,
          model:
            maint.equipos?.equipment_detail?.detalle_tecnico?.modelo ||
            'ADOSADO',
          location: translateUbicacion(maint.equipos?.ubicacion),
          detalle_ubicacion: maint.equipos?.detalle_ubicacion || '',
          voltage: firstMeasurement?.voltage,
          amperage: firstMeasurement?.amperage,
          cableSize: firstMeasurement?.cableDiameter,
          circuits: detail.checklist ? Object.keys(detail.checklist).length : 0,
          prePhotos: (detail.prePhotos || [])
            .filter((p: any) => p.category !== 'thermo')
            .map((p: any) => ({ url: p.url || p.uri })),
          thermoPhotos: (detail.prePhotos || [])
            .filter((p: any) => p.category === 'thermo')
            .map((p: any) => ({ url: p.url || p.uri })),
          postPhotos: (detail.postPhotos || []).map((p: any) => ({
            url: p.url || p.uri,
          })),
          observations: detail.observations,
          itemObservations: normalizedItemObservations,
          protocol: response?.protocol || detail.protocol,
        });
      }

      if (!isActiveGeneration()) {
        return;
      }

      // Build report data
      const locationName = propertyContext.code
        ? `${propertyContext.code} - ${propertyContext.name}`
        : propertyContext.name;

      const selectedPatInstruments = Array.from(patInstrumentsMap.values()).map(
        item => ({
          name: item.instrumento,
          brand: item.marca || undefined,
          model: item.modelo || 'N/A',
          serial: item.serie || 'N/A',
        }),
      );
      const selectedElectricalInstruments = Array.from(
        electricalInstrumentsMap.values(),
      ).map(item => ({
        name: item.instrumento,
        brand: item.marca || undefined,
        model: item.modelo || 'N/A',
        serial: item.serie || 'N/A',
      }));

      const defaultPATInstrument = {
        name: 'TELURÓMETRO',
        brand: 'HIOKI',
        model: 'N/A',
        serial: 'N/A',
      };
      const defaultElectricalInstrument = {
        name: 'PINZA MULTIMÉTRICA',
        brand: 'FLUKE',
        model: '376FC',
        serial: 'VERIFICAR',
      };

      const reportData: MaintenanceSessionReport = {
        clientName: propertyContext.name,
        address: propertyContext.address,
        locationName,
        propertyCode: propertyContext.code || undefined,
        propertyCity: propertyContext.city || undefined,
        propertyImageUrl: propertyContext.imageUrl,
        serviceDescription: isPATReport
          ? 'MANTENIMIENTO PREVENTIVO DE SISTEMA DE PUESTA A TIERRA'
          : 'MANTENIMIENTO PREVENTIVO DE TABLEROS ELÉCTRICOS',
        serviceDate: selectedSession.date,
        generatedAt: new Date().toISOString(),
        sessionCode: selectedSession.codigo,
        equipments,
        measurementInstrument: isPATReport
          ? selectedPatInstruments[0] || defaultPATInstrument
          : selectedElectricalInstruments[0] || defaultElectricalInstrument,
        measurementInstruments: isPATReport
          ? selectedPatInstruments.length > 0
            ? selectedPatInstruments
            : [defaultPATInstrument]
          : undefined,
        recommendations:
          sessionNotes?.recommendations?.trim() ||
          sessionRecommendations ||
          undefined,
        conclusions:
          sessionNotes?.conclusions?.trim() || sessionConclusions || undefined,
      };

      setGenerationProgress('Generando archivo PDF...');
      const uri = await newPdfReportService.generateReport(type, reportData);

      if (!isActiveGeneration()) {
        return;
      }

      setPdfUri(uri);

      setReportSummary({
        propertyName: propertyContext.name,
        sessionDate: selectedSession.displayDate,
        totalEquipments: equipments.length,
        totalOk: totalOkItems,
        totalIssues: totalIssueItems,
      });
    } catch (error) {
      if (!isActiveGeneration()) {
        return;
      }

      console.error('Error generating report:', error);
      Alert.alert(
        'Error',
        'No se pudo generar el informe. Intente nuevamente.',
      );
      setPdfModalVisible(false);
    } finally {
      if (isActiveGeneration()) {
        setIsGeneratingPdf(false);
      }
    }
  };

  const handleClosePdfModal = () => {
    activeGenerationIdRef.current += 1;
    setIsGeneratingPdf(false);
    setGenerationProgress('');
    setPdfModalVisible(false);
    setPdfUri(null);
    setReportSummary(null);
  };

  const renderSessionItem = useCallback(
    ({ item: session }: { item: SessionHistoryItem }) => (
      <SessionCard
        session={session}
        onShowReportOptions={handleShowReportOptions}
      />
    ),
    [handleShowReportOptions],
  );

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.container}>
        <MaintenanceHeader
          title="Historial de Mantenimientos"
          iconName="history"
        />

        {propertyName && (
          <View style={styles.propertyBadge}>
            <Ionicons name="business-outline" size={18} color="#06B6D4" />
            <Text style={styles.propertyName}>{propertyName}</Text>
          </View>
        )}

        {isLoading ? (
          <View style={styles.centerContainer}>
            <ActivityIndicator size="large" color="#06B6D4" />
          </View>
        ) : sessions.length === 0 ? (
          <View style={styles.centerContainer}>
            <MaterialIcons
              name="history-toggle-off"
              size={64}
              color="#D1D5DB"
            />
            <Text style={styles.emptyText}>No hay historial disponible</Text>
          </View>
        ) : (
          <FlatList
            data={sessions}
            keyExtractor={item => item.date}
            renderItem={renderSessionItem}
            style={styles.listContainer}
            contentContainerStyle={styles.listContent}
            showsVerticalScrollIndicator={false}
            refreshControl={
              <RefreshControl refreshing={isRefetching} onRefresh={() => { void refetch(); }} />
            }
            initialNumToRender={8}
            maxToRenderPerBatch={8}
            windowSize={7}
            removeClippedSubviews={Platform.OS === 'android'}
          />
        )}
      </View>

      <ReportTypeModal
        visible={reportTypeModalVisible}
        onClose={() => setReportTypeModalVisible(false)}
        onSelectType={handleReportTypeSelect}
        isGenerating={isGeneratingPdf}
        equipmentType={selectedSession?.equipmentType}
      />

      <PDFReportModal
        visible={pdfModalVisible}
        onClose={handleClosePdfModal}
        title={pdfModalTitle}
        pdfUri={pdfUri}
        isGenerating={isGeneratingPdf}
        generationProgress={generationProgress}
        reportSummary={reportSummary ?? undefined}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#fff',
  },
  container: {
    flex: 1,
    backgroundColor: '#F9FAFB',
    paddingHorizontal: 20,
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  propertyBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#E0F7FA',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 12,
    marginTop: 16,
    marginBottom: 8,
    gap: 8,
  },
  propertyName: {
    fontSize: 15,
    fontWeight: '600',
    color: '#0891B2',
    flex: 1,
  },
  listContainer: {
    marginTop: 12,
  },
  listContent: {
    paddingBottom: 40,
  },
  emptyText: {
    fontSize: 16,
    color: '#6B7280',
    marginTop: 16,
  },
  sessionCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 20,
    marginBottom: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 3,
  },
  cardHeader: {
    marginBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#F3F4F6',
    paddingBottom: 12,
  },
  dateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4,
  },
  dateText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#1F2937',
  },
  codigoMainText: {
    fontSize: 14,
    color: '#6B7280',
    fontWeight: '500',
    marginLeft: 28,
  },
  statsRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginBottom: 16,
  },
  statItem: {
    alignItems: 'center',
  },
  statLabel: {
    fontSize: 12,
    color: '#6B7280',
    marginBottom: 4,
  },
  statValue: {
    fontSize: 18,
    fontWeight: '700',
    color: '#1F2937',
  },
  actionRow: {
    flexDirection: 'row',
    gap: 12,
  },
  reportButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#06B6D4',
    paddingVertical: 14,
    borderRadius: 12,
    gap: 8,
  },
  reportButtonText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '700',
  },
  pendingBadge: {
    backgroundColor: '#FEF3C7',
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: 'center',
  },
  pendingText: {
    color: '#D97706',
    fontWeight: '600',
    fontSize: 14,
  },
  pressed: {
    opacity: 0.82,
  },
});
