import 'react-native-reanimated';

import {
  DarkTheme,
  DefaultTheme,
  ThemeProvider,
} from 'expo-router/react-navigation';
import { Stack, usePathname, useGlobalSearchParams } from 'expo-router';
import { endChecklistVisitOutside } from '@/services/checklist-qr-scan';
import { StatusBar } from 'expo-status-bar';
import * as Updates from 'expo-updates';

import { AuthProvider } from '@/contexts/AuthContext';
import { AppUpdatePrompt } from '@/components/app-update-prompt';
import { UserRoleProvider } from '@/contexts/UserRoleContext';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { QueryProvider } from '@/lib/query-provider';
import { useMemoryWarning } from '@/hooks/useMemoryWarning';
import { SyncActivityModal } from '@/components/sync-activity-modal';
import { ErrorBoundary } from '@/components/ErrorBoundary';

import { useEffect } from 'react';
import { DatabaseService } from '@/services/database';
import { syncService } from '@/services/sync';
import { syncQueue } from '@/services/sync-queue';
import * as Sentry from '@sentry/react-native';

const sentryDsn = process.env.EXPO_PUBLIC_SENTRY_DSN || process.env.SENTRY_DSN;

Sentry.init({
  dsn: sentryDsn,

  // Adds more context data to events (IP address, cookies, user, etc.)
  // For more information, visit: https://docs.sentry.io/platforms/react-native/data-management/data-collected/
  sendDefaultPii: true,

  // Enable Logs
  enableLogs: true,

  // Configure Session Replay
  // Mobile Replay adds continuous screenshot/redaction overhead.
  // Disabled for normal sessions to reduce memory pressure on Android;
  // only capture replays when an error occurs.
  replaysSessionSampleRate: 0,
  replaysOnErrorSampleRate: 1,
  integrations: [Sentry.mobileReplayIntegration()],

  // uncomment the line below to enable Spotlight (https://spotlightjs.com)
  // spotlight: __DEV__,
});

// Global handler for unhandled promise rejections — captures to Sentry
// instead of letting the app crash silently.
if (typeof globalThis !== 'undefined') {
  const originalHandler = (globalThis as any).ErrorUtils?.getGlobalHandler?.();

  (globalThis as any).ErrorUtils?.setGlobalHandler?.(
    (error: Error, isFatal?: boolean) => {
      Sentry.captureException(error, {
        tags: { fatal: String(!!isFatal), handler: 'global' },
      });
      if (__DEV__) {
        console.error('[Global Error]', error);
      }
      // Call original handler so RN's red box still works in dev
      originalHandler?.(error, isFatal);
    },
  );
}

export default Sentry.wrap(function RootLayout() {
  const colorScheme = useColorScheme();
  useMemoryWarning();
  const pathname = usePathname();
  const { equipoId } = useGlobalSearchParams<{ equipoId?: string }>();
  useEffect(() => {
    endChecklistVisitOutside(pathname, equipoId);
  }, [pathname, equipoId]);

  // Ordered initialization: DB first, then sync services
  useEffect(() => {
    let isMounted = true;

    (async () => {
      try {
        await DatabaseService.initDatabase();
        if (!isMounted) return;

        // Only start sync services after DB is ready
        await syncQueue.start();
        if (!isMounted) return;

        await syncService.start();
        if (isMounted) {
          console.log('[Init] Database and sync services initialized');
        }
      } catch (err) {
        console.error('[Init] Initialization failed:', err);
        Sentry.captureException(err);
      }
    })();

    return () => {
      isMounted = false;
      syncService.cleanup();
      syncQueue.cleanup();
    };
  }, []);

  return (
    <QueryProvider>
      <AuthProvider>
        <UserRoleProvider>
          <ThemeProvider
            value={colorScheme === 'light' ? DefaultTheme : DarkTheme}>
            <ErrorBoundary fallbackMessage="La aplicación tuvo un error inesperado. Presiona reintentar para continuar.">
              <Stack screenOptions={{ headerShown: false }}>
                <Stack.Screen name="auth" />
                <Stack.Screen name="(tabs)" />
                <Stack.Screen name="inventory" />
              </Stack>
              {Updates.isEnabled && <AppUpdatePrompt />}
            </ErrorBoundary>
            <SyncActivityModal />
            <StatusBar style="dark" />
          </ThemeProvider>
        </UserRoleProvider>
      </AuthProvider>
    </QueryProvider>
  );
});
