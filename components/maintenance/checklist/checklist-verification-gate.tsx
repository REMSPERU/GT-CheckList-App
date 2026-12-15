import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { Alert, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { requiresVisitPermission } from '@/services/visit-preference';
import { useVisitPermission } from '@/components/visit-permission';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import { EquipmentScanner } from '@/components/equipment-scanner';
import { useUserRole } from '@/hooks/use-user-role';
import { captureChecklistLocation } from '@/services/checklist-location';
import {
  getChecklistLabels,
  getCurrentChecklistScan,
  subscribeChecklistScan,
  getChecklistScan,
  rememberChecklistScan,
} from '@/services/checklist-qr-scan';
import { getLocalChecklistQrEquipment } from '@/services/db/queries';
import { DatabaseService } from '@/services/database';
import { queueQrReport } from '@/services/db/qr-reports';
import { syncService } from '@/services/sync';
import {
  type ChecklistVerification,
  type ChecklistLocationEvidence,
} from '@/types/checklist-verification';
import { unconfirmedChecklistLocation } from '@/utils/checklist-visit';

interface Visit {
  verified: boolean;
  requestLocation?: () => void;
  checkingLocation: boolean;
  confirmSubmission: (
    proof: ChecklistVerification,
  ) => Promise<ChecklistVerification | null>;
  verify: () => Promise<ChecklistVerification | null>;
}
const VisitContext = createContext<Visit | null>(null);
export const useChecklistVisit = () => useContext(VisitContext);

export function ChecklistVisitStatus() {
  const visit = useChecklistVisit();
  if (!visit) return null;
  return (
    <View style={styles.status}>
      <View style={styles.scanRow}>
        <Text style={styles.label}>
          {visit.verified ? 'QR verificado' : 'QR pendiente'}
        </Text>
        {!visit.verified && (
          <Pressable
            accessibilityRole="button"
            onPress={() => void visit.verify()}>
            <Text style={styles.link}>Escanear QR</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

interface Props {
  propertyId: string;
  equipmentTypeId: string;
  equipmentId: string;
  children: ReactNode;
}

export function ChecklistVerificationGate(props: Props) {
  const { user } = useAuth();
  const { canSubmitChecklists, isTechnician } = useUserRole();
  if (!canSubmitChecklists) return props.children;
  return (
    <ChecklistVisit
      key={JSON.stringify([
        user?.id,
        props.propertyId,
        props.equipmentId,
        isTechnician,
      ])}
      isTechnician={isTechnician}
      {...props}
      userId={user?.id ?? ''}
    />
  );
}

function ChecklistVisit({
  propertyId,
  equipmentId,
  equipmentTypeId,
  userId,
  isTechnician,
  children,
}: Props & { userId: string; isTechnician: boolean }) {
  const scope = useQuery({
    queryKey: [
      'checklist-verification-scope',
      userId,
      propertyId,
      equipmentTypeId,
      equipmentId,
    ],
    networkMode: 'always',
    gcTime: 0,
    queryFn: async () => {
      const property = await DatabaseService.getLocalPropertyById(propertyId);
      if (!property) throw new Error('No se pudo cargar el inmueble.');
      const equipment = await getLocalChecklistQrEquipment(
        propertyId,
        equipmentTypeId,
        equipmentId,
      );
      return { property, labels: getChecklistLabels(equipmentId, equipment) };
    },
  });
  const property = scope.data?.property;
  const labels = scope.data?.labels ?? [];
  const [open, setOpen] = useState(false);
  const pending = useRef<
    ((value: ChecklistVerification | null) => void) | null
  >(null);
  const latest = useRef<ChecklistLocationEvidence | null>(null);
  const reading = useRef<Promise<ChecklistLocationEvidence> | null>(null);
  const radius = isTechnician ? property?.checklist_location_radius_m : null;
  const lat = property?.latitude;
  const lon = property?.longitude;
  const canCheckLocation = isTechnician && requiresVisitPermission(property);
  const access = useVisitPermission(userId, canCheckLocation);

  useEffect(() => {
    latest.current = null;
    reading.current = null;
    if (!radius) return;
    if (!canCheckLocation || !access.granted) {
      latest.current = unconfirmedChecklistLocation(
        canCheckLocation ? 'permission' : 'missing_coordinates',
      );
      return;
    }
    const controller = new AbortController();
    latest.current = unconfirmedChecklistLocation('pending_at_save');
    const capture = captureChecklistLocation(
      { latitude: lat ?? null, longitude: lon ?? null, radiusM: radius },
      controller.signal,
    );
    reading.current = capture;
    void capture.then(result => {
      if (!controller.signal.aborted) latest.current = result;
    });
    return () => {
      reading.current = null;
      controller.abort();
    };
  }, [canCheckLocation, access.granted, radius, lat, lon]);
  useEffect(
    () => () => {
      pending.current?.(null);
      pending.current = null;
    },
    [],
  );
  const scan = useSyncExternalStore(
    subscribeChecklistScan,
    getCurrentChecklistScan,
    () => null,
  );
  const verified =
    scan?.userId === userId &&
    scan.propertyId === propertyId &&
    labels.some(
      label =>
        label.equipmentId === scan.equipmentId && label.code === scan.code,
    );
  const evidence = () => {
    for (const label of labels) {
      const qrScannedAt = getChecklistScan({ userId, propertyId, ...label });
      if (qrScannedAt)
        return {
          qrScannedAt,
          qrEquipmentId: label.equipmentId,
          qrCode: label.code,
          location: radius
            ? (latest.current ??
              unconfirmedChecklistLocation('pending_at_save'))
            : null,
        };
    }
    return null;
  };
  const finish = (result: ChecklistVerification | null) => {
    pending.current?.(result);
    pending.current = null;
    setOpen(false);
  };
  const report = async () => {
    try {
      await queueQrReport(userId, equipmentId);
      finish(null);
      void syncService.triggerSync('qr-report', { pushOnly: true });
      Alert.alert('Reporte guardado');
    } catch {
      Alert.alert('No se pudo guardar el reporte');
    }
  };
  const verify = async () => {
    const previous = evidence();
    if (previous) return previous;
    if (!userId || !scope.data) {
      Alert.alert(
        'No se pudo cargar el activo',
        'Vuelve a intentarlo cuando tengas conexión.',
      );
      void scope.refetch();
      return null;
    }
    if (!labels.length) {
      if (!isTechnician) {
        Alert.alert(
          'Etiqueta sin código único',
          'Revisa el código en la ficha del activo.',
        );
        return null;
      }
      Alert.alert('Etiqueta sin código único', undefined, [
        { text: 'Cancelar' },
        { text: 'Reportar etiqueta', onPress: () => void report() },
      ]);
      return null;
    }
    if (pending.current) return null;
    return new Promise<ChecklistVerification | null>(resolve => {
      pending.current = resolve;
      setOpen(true);
    });
  };
  return (
    <VisitContext.Provider
      value={{
        verify,
        verified,
        requestLocation: access.needsPermission ? access.request : undefined,
        checkingLocation: access.checking,
        confirmSubmission: async proof => {
          if (!isTechnician) return { ...proof, location: null };
          // Reuse the single reading initiated on entry, including after a late grant.
          const current = reading.current;
          if (current) await current;
          if (current !== reading.current) return null;
          const config = await DatabaseService.getLocalPropertyById(propertyId);
          if (
            !config ||
            config.checklist_location_radius_m !== radius ||
            config.latitude !== lat ||
            config.longitude !== lon
          ) {
            void scope.refetch();
            Alert.alert(
              'La configuración de la visita cambió.',
              'Vuelve a intentar el guardado.',
            );
            return null;
          }
          if (!(await access.recheck())) return null;
          if (
            canCheckLocation &&
            (!current ||
              current !== reading.current ||
              latest.current?.reason === 'permission')
          ) {
            Alert.alert(
              'Vuelve a abrir el checklist para verificar la visita.',
            );
            return null;
          }
          return { ...proof, location: latest.current };
        },
      }}>
      {children}
      {!open && access.prompt}
      <Modal
        visible={open}
        onRequestClose={() => finish(null)}
        animationType="slide">
        {open && (
          <SafeAreaView style={styles.modal}>
            <EquipmentScanner
              expected={labels.map(label => label.code).join(' / ')}
              verify={code => {
                const label = labels.find(
                  item => item.code.toUpperCase() === code.toUpperCase(),
                );
                if (!label || !pending.current) return false;
                rememberChecklistScan(
                  { userId, propertyId, ...label },
                  equipmentId,
                );
                finish(evidence());
                return true;
              }}
            />
            <View style={styles.actions}>
              <Pressable
                onPress={() => finish(null)}
                accessibilityRole="button">
                <Text style={styles.link}>Volver</Text>
              </Pressable>
              {isTechnician && (
                <Pressable
                  onPress={() => void report()}
                  accessibilityRole="button">
                  <Text style={styles.link}>Reportar etiqueta</Text>
                </Pressable>
              )}
            </View>
          </SafeAreaView>
        )}
      </Modal>
    </VisitContext.Provider>
  );
}
const styles = StyleSheet.create({
  modal: { flex: 1, backgroundColor: '#fff' },
  status: { gap: 3, marginBottom: 8 },
  label: { fontSize: 14, fontWeight: '700', color: '#0f172a' },
  scanRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  actions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    padding: 16,
  },
  link: { fontWeight: '700', color: '#0e7490', padding: 6 },
});
