import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useNetInfo } from '@react-native-community/netinfo';
import { usePathname } from 'expo-router';
import * as Updates from 'expo-updates';

import { AppAlertModal } from '@/components/app-alert-modal';
import { useAuth } from '@/contexts/AuthContext';

const CHECK_INTERVAL_MS = 5 * 60 * 1000;
const MIN_CHECK_GAP_MS = 60 * 1000;

export function AppUpdatePrompt() {
  const pathname = usePathname();
  const { user, isLoading } = useAuth();
  const { isConnected, isInternetReachable } = useNetInfo();
  const {
    isChecking,
    isDownloading,
    isStartupProcedureRunning,
    isUpdatePending,
  } = Updates.useUpdates();
  const [foreground, setForeground] = useState(
    () => AppState.currentState === 'active',
  );
  const [deferred, setDeferred] = useState(false);
  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState(false);
  const nextCheckAt = useRef(0);
  const checking = useRef(false);
  const applyingUpdate = useRef(false);
  const wasOffline = useRef(false);

  const offline = isConnected === false || isInternetReachable === false;
  // These landing screens cannot contain an open checklist or another edit form.
  const safeScreen = pathname === '/' || pathname === '/checklist';
  const canApply =
    Boolean(user) && !isLoading && foreground && safeScreen && isUpdatePending;

  const checkForUpdate = useEffectEvent(async () => {
    if (
      AppState.currentState !== 'active' ||
      offline ||
      checking.current ||
      isStartupProcedureRunning ||
      isChecking ||
      isDownloading ||
      isUpdatePending ||
      Date.now() < nextCheckAt.current
    ) {
      return;
    }

    checking.current = true;
    nextCheckAt.current = Date.now() + MIN_CHECK_GAP_MS;
    try {
      const update = await Updates.checkForUpdateAsync();
      if (update.isAvailable || update.isRollBackToEmbedded) {
        await Updates.fetchUpdateAsync();
      }
    } catch (error) {
      if (__DEV__)
        console.warn('[AppUpdate] No se pudo buscar la actualización', error);
    } finally {
      checking.current = false;
    }
  });

  useEffect(() => {
    const listener = AppState.addEventListener('change', state => {
      const active = state === 'active';
      setForeground(active);
      if (active) {
        setDeferred(false);
        void checkForUpdate();
      }
    });
    return () => listener.remove();
  }, []);

  useEffect(() => {
    if (!foreground) return;
    const timer = setInterval(() => void checkForUpdate(), CHECK_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [foreground]);

  useEffect(() => {
    if (wasOffline.current && !offline && isConnected === true) {
      void checkForUpdate();
    }
    wasOffline.current = offline;
  }, [isConnected, offline]);

  async function applyUpdate() {
    if (
      !canApply ||
      AppState.currentState !== 'active' ||
      applyingUpdate.current
    )
      return;

    applyingUpdate.current = true;
    setApplying(true);
    setApplyError(false);
    try {
      await Updates.reloadAsync();
    } catch {
      applyingUpdate.current = false;
      setApplying(false);
      setApplyError(true);
    }
  }

  return (
    <AppAlertModal
      visible={canApply && !deferred}
      title="Actualización lista"
      message={
        applyError
          ? 'No se pudo recargar GEMA. Puedes volver a intentarlo.'
          : 'GEMA se recargará para aplicar la actualización.'
      }
      buttonText="Más tarde"
      onClose={() => {
        if (!applyingUpdate.current) setDeferred(true);
      }}
      confirmAction={{
        label: applying ? 'Actualizando…' : 'Actualizar ahora',
        onPress: () => void applyUpdate(),
        disabled: applying,
      }}
    />
  );
}
