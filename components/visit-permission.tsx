import { useEffect, useId, useState } from 'react';
import { AppState } from 'react-native';
import { useIsFocused } from 'expo-router';
import { useQuery } from '@tanstack/react-query';

import { AppAlertModal } from '@/components/app-alert-modal';
import { useAuth } from '@/contexts/AuthContext';
import {
  readVisitAccess,
  saveVisitPreference,
  VISIT_NOTICE,
} from '@/services/visit-preference';

/** Sharing the decision never shares a location reading between visits. */
export function useVisitPermission(userId: string, required: boolean) {
  // A mounted home tab may still cache an earlier decision after a change in Account.
  const screen = useId();
  const focused = useIsFocused();
  const [manual, setManual] = useState(false);
  const [busy, setBusy] = useState(false);
  const enabled = Boolean(userId && required && focused);
  const { data, refetch } = useQuery({
    queryKey: ['visit-permission', userId, screen],
    queryFn: () => readVisitAccess(userId),
    enabled,
    networkMode: 'always',
    gcTime: 0,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
  });
  useEffect(() => {
    if (!enabled) return;
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') void refetch();
    });
    return () => subscription.remove();
  }, [enabled, refetch]);

  const firstVisit = data === 'ask' || data === 'ask-settings';
  const needsSettings = data === 'settings' || data === 'ask-settings';

  async function choose(allow: boolean) {
    if (busy) return;
    setManual(false);
    setBusy(true);
    try {
      await saveVisitPreference(userId, allow);
      await refetch();
    } finally {
      setBusy(false);
    }
  }

  return {
    granted: enabled && data === 'granted',
    checking: required && (busy || !data || firstVisit),
    needsPermission:
      required && !busy && (data === 'denied' || data === 'settings'),
    request: () => setManual(true),
    recheck: async () => {
      if (!required) return true;
      const result = await refetch();
      return result.isSuccess && result.data === 'granted';
    },
    prompt: (
      <AppAlertModal
        visible={enabled && !busy && (manual || firstVisit)}
        title="Verificación de la visita"
        message={VISIT_NOTICE}
        buttonText={manual ? 'Cancelar' : 'No permitir'}
        onClose={() => (manual ? setManual(false) : void choose(false))}
        confirmAction={{
          label: needsSettings ? 'Abrir ajustes' : 'Permitir',
          onPress: () => void choose(true),
        }}
      />
    ),
  };
}

export function HomeVisitPermission() {
  const { user } = useAuth();
  const { prompt } = useVisitPermission(user?.id ?? '', true);
  return prompt;
}
