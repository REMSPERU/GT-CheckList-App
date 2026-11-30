import type { ReactNode } from 'react';
import { Stack } from 'expo-router';
import { GemaPropertyAccess } from '@/components/gema-property-access';
import { useUserRole } from '@/hooks/use-user-role';

function InventoryScreenAccess({
  children,
  routeName,
  params,
}: {
  children: ReactNode;
  routeName: string;
  params?: { propertyId?: string; equipoId?: string };
}) {
  const { canViewInventory, canCreateMobileAssets } = useUserRole();
  const isAddEquipment = routeName === '[equipamentoId]/add-equipo';

  return (
    <GemaPropertyAccess
      enabled={isAddEquipment ? canCreateMobileAssets : canViewInventory}
      propertyId={params?.propertyId}
      equipmentId={params?.equipoId}>
      {children}
    </GemaPropertyAccess>
  );
}

export default function InventoryLayout() {
  return (
    <Stack
      screenOptions={{ headerShown: false }}
      // La espera por permisos de una pantalla no debe desmontar la pila.
      screenLayout={({ children, route }) => (
        <InventoryScreenAccess routeName={route.name} params={route.params}>
          {children}
        </InventoryScreenAccess>
      )}>
      <Stack.Screen name="systems" />
      <Stack.Screen name="[sistemaId]/equipamentos" />
      <Stack.Screen name="[equipamentoId]/equipos" />
      <Stack.Screen name="[equipamentoId]/add-equipo" />
      <Stack.Screen name="[equipoId]/index" />
      <Stack.Screen name="[equipoId]/detail" />
      <Stack.Screen name="[equipoId]/history" />
    </Stack>
  );
}
