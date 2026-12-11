import { Redirect } from 'expo-router';
import { useUserRole } from '@/hooks/use-user-role';
import { EquipmentScanner } from '@/components/equipment-scanner';

export default function QRScannerScreen() {
  const { isLoaded, canScanEquipment } = useUserRole();
  if (!isLoaded) return null;
  return canScanEquipment ? <EquipmentScanner /> : <Redirect href="/" />;
}
