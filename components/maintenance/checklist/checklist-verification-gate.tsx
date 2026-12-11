import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  CameraView,
  useCameraPermissions,
  type BarcodeScanningResult,
} from 'expo-camera';
import { useFocusEffect, useRouter } from 'expo-router';
import {
  ActivityIndicator,
  Linking,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';

import { useAuth } from '@/contexts/AuthContext';
import { useUserRole } from '@/hooks/use-user-role';
import { captureChecklistLocation } from '@/services/checklist-location';
import {
  getChecklistLabels,
  getChecklistScan,
  type ChecklistLabel,
  rememberChecklistScan,
} from '@/services/checklist-qr-scan';
import { getLocalChecklistQrEquipment } from '@/services/db/queries';
import { DatabaseService } from '@/services/database';
import type {
  ChecklistLocationEvidence,
  ChecklistVerification,
} from '@/types/checklist-verification';
import { unconfirmedChecklistLocation } from '@/utils/checklist-visit';
import { extractEquipmentCode } from '@/utils/equipment-qr';

interface ChecklistVerificationGateProps {
  propertyId: string;
  equipmentTypeId: string;
  equipmentId: string;
  children: (verification: ChecklistVerification | null) => ReactNode;
}

export function ChecklistVerificationGate(
  props: ChecklistVerificationGateProps,
) {
  const { user } = useAuth();
  const { isTechnician } = useUserRole();
  const { propertyId, equipmentId, equipmentTypeId } = props;
  const scope = useQuery({
    queryKey: [
      'checklist-verification-scope',
      user?.id,
      propertyId,
      equipmentTypeId,
      equipmentId,
    ],
    enabled: isTechnician && !!user && !!propertyId,
    networkMode: 'always',
    retry: false,
    gcTime: 0,
    queryFn: async () => {
      const property = await DatabaseService.getLocalPropertyById(propertyId);
      if (!property)
        throw new Error('Falta el inmueble en el inventario local.');
      const equipment = await getLocalChecklistQrEquipment(
        propertyId,
        equipmentTypeId,
        equipmentId,
      );
      return { property, equipment };
    },
  });

  if (!isTechnician) return props.children(null);
  if (!user || !propertyId || scope.isError) {
    return (
      <ChecklistQrScreen message="No se pudo verificar el inmueble. Sincroniza su inventario y vuelve a abrir el checklist." />
    );
  }
  if (scope.isPending) return <ChecklistQrScreen loading />;

  const { property, equipment } = scope.data;
  const labels = getChecklistLabels(equipmentId, equipment);
  if (!labels.length) {
    return (
      <ChecklistQrScreen
        reportCode={equipment?.entryCode ?? equipmentId}
        message="El código del equipo falta o no identifica un solo activo. Repórtalo a Gestión Técnica para que lo corrijan."
      />
    );
  }

  return (
    <EquipmentChecklistGate
      key={JSON.stringify([user.id, propertyId, equipmentId, labels])}
      userId={user.id}
      propertyId={propertyId}
      entryId={equipmentId}
      labels={labels}
      radiusM={property.checklist_location_radius_m}
      latitude={property.latitude}
      longitude={property.longitude}>
      {props.children}
    </EquipmentChecklistGate>
  );
}

interface EquipmentChecklistGateProps {
  entryId: string;
  userId: string;
  propertyId: string;
  labels: ChecklistLabel[];
  radiusM: number | null;
  latitude: number | null;
  longitude: number | null;
  children: ChecklistVerificationGateProps['children'];
}

function EquipmentChecklistGate({
  entryId,
  userId,
  propertyId,
  labels,
  radiusM,
  latitude,
  longitude,
  children,
}: EquipmentChecklistGateProps) {
  const [propertyAtOpening] = useState(() =>
    radiusM !== null && radiusM > 0 ? { latitude, longitude, radiusM } : null,
  );
  const [scan, setScan] = useState(() => {
    for (const label of labels) {
      const scannedAt = getChecklistScan({ userId, propertyId, ...label });
      if (scannedAt) return { ...label, scannedAt };
    }
    return null;
  });
  const [location, setLocation] = useState<ChecklistLocationEvidence | null>(
    () =>
      propertyAtOpening
        ? unconfirmedChecklistLocation('pending_at_save')
        : null,
  );

  useEffect(() => {
    if (!propertyAtOpening) return;
    const controller = new AbortController();
    void captureChecklistLocation(propertyAtOpening, controller.signal).then(
      value => {
        if (!controller.signal.aborted) setLocation(value);
      },
    );
    return () => controller.abort();
  }, [propertyAtOpening]);

  if (scan)
    return children({
      qrScannedAt: scan.scannedAt,
      qrEquipmentId: scan.equipmentId,
      qrCode: scan.code,
      location,
    });
  return (
    <ChecklistQrScreen
      labels={labels}
      onConfirm={label => {
        const scannedAt = rememberChecklistScan(
          { userId, propertyId, ...label },
          entryId,
        );
        setScan({ ...label, scannedAt });
      }}
    />
  );
}

function ChecklistQrScreen({
  labels,
  onConfirm,
  message,
  loading,
  reportCode = labels?.[0]?.code,
}: {
  labels?: ChecklistLabel[];
  onConfirm?: (label: ChecklistLabel) => void;
  message?: string;
  loading?: boolean;
  reportCode?: string;
}) {
  const code = labels?.map(label => label.code).join(' o ');
  const router = useRouter();
  const [permission, requestPermission] = useCameraPermissions();
  const [cameraOpen, setCameraOpen] = useState(false);
  const [notice, setNotice] = useState('');
  const confirmed = useRef(false);

  const focused = useRef(false);
  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      return () => {
        focused.current = false;
        setCameraOpen(false);
      };
    }, []),
  );

  const scan = ({ data }: BarcodeScanningResult) => {
    if (!focused.current || !onConfirm || confirmed.current) return;
    const scannedCode = extractEquipmentCode(data);
    const label = labels?.find(
      item => item.code.toUpperCase() === scannedCode.toUpperCase(),
    );
    if (!label) {
      setNotice(
        scannedCode
          ? `El QR de ${scannedCode} no corresponde. Escanea la etiqueta de ${code}.`
          : 'Acerca la etiqueta QR del equipo e inténtalo de nuevo.',
      );
      return;
    }

    confirmed.current = true;
    setCameraOpen(false);
    onConfirm(label);
  };

  const openCamera = async () => {
    try {
      const result = permission?.granted ? permission : await requestPermission();
      if (!focused.current) return;
      if (result.granted) setCameraOpen(true);
      else setNotice('Habilita el acceso a la cámara para verificar el equipo.');
    } catch {
      if (focused.current) {
        setNotice('No se pudo acceder a la cámara. Vuelve a intentarlo.');
      }
    }
  };

  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.card}>
          <Text style={styles.title}>QR pendiente de escaneo</Text>
          {code ? <Text style={styles.code}>{code}</Text> : null}
          {loading ? <ActivityIndicator color="#047857" /> : null}
          <Text style={styles.text}>
            {message ??
              (loading
                ? 'Cargando el inventario…'
                : 'Escanea la etiqueta del activo para iniciar el checklist.')}
          </Text>
          {cameraOpen ? (
            <CameraView
              style={styles.camera}
              facing="back"
              barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
              onBarcodeScanned={scan}
              onMountError={() => {
                setCameraOpen(false);
                setNotice('No se pudo abrir la cámara. Vuelve a intentarlo.');
              }}
            />
          ) : null}
          {notice ? (
            <Text accessibilityLiveRegion="polite" style={styles.notice}>
              {notice}
            </Text>
          ) : null}
          {code ? (
            <>
              {!cameraOpen ? (
                <Pressable
                  accessibilityRole="button"
                  style={styles.button}
                  onPress={openCamera}>
                  <Text style={styles.buttonText}>Escanear QR</Text>
                </Pressable>
              ) : null}
              {permission && !permission.granted && !permission.canAskAgain ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void Linking.openSettings()}>
                  <Text style={styles.link}>Abrir configuración</Text>
                </Pressable>
              ) : null}
              <Text style={styles.text}>
                Si la etiqueta falta o no se lee, reporta el código del equipo a
                Gestión Técnica. El checklist quedará pendiente.
              </Text>
            </>
          ) : null}
          {reportCode ? (
            <Pressable
              accessibilityRole="button"
              onPress={() =>
                void Share.share({
                  message: `Hola, reporto un problema con el QR del activo ${reportCode}. El checklist quedó pendiente.`,
                }).catch(() => {
                  setNotice(
                    'No se pudo abrir el menú para compartir el reporte.',
                  );
                })
              }>
              <Text style={styles.link}>Reportar problema con el QR</Text>
            </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="button"
            onPress={() =>
              router.canGoBack() ? router.back() : router.replace('/')
            }>
            <Text style={styles.link}>Volver</Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#f0fdf4' },
  content: { flexGrow: 1, padding: 16, justifyContent: 'center' },
  card: {
    padding: 18,
    gap: 12,
    borderRadius: 18,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#d1fae5',
  },
  title: { color: '#0f172a', fontSize: 22, fontWeight: '700' },
  code: { color: '#065f46', fontSize: 16, fontWeight: '700' },
  text: { color: '#475569', fontSize: 14, lineHeight: 20 },
  notice: { color: '#92400e', fontSize: 14, fontWeight: '600' },
  camera: { height: 200, borderRadius: 12, overflow: 'hidden' },
  button: { backgroundColor: '#047857', padding: 13, borderRadius: 10 },
  buttonText: { color: '#fff', fontWeight: '700', textAlign: 'center' },
  link: { color: '#047857', fontWeight: '700', paddingVertical: 5 },
});
