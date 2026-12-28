'use client';

import type { JournalPage } from '@/services/admin/asset-activity.service';
import type { InventorySummary } from '@/app/admin/equipos/_inventory/types';
import { useRouter } from 'next/navigation';
import {
  createContext,
  useContext,
  useCallback,
  useEffect,
  useState,
  type ReactNode,
} from 'react';

import { getCurrentAdminUser, signOut } from '@/services/auth/auth.service';
import type { AdminUser } from '@/types/auth';

interface AdminSessionContextValue {
  user: AdminUser | null;
  initialJournal?: JournalPage;
  initialInventory?: InventorySummary;
  clearInventory: () => void;
  isCheckingSession: boolean;
  sessionError: string | null;
  handleSignOut: () => Promise<void>;
}

const AdminSessionContext = createContext<AdminSessionContextValue | null>(
  null,
);

interface AdminSessionProviderProps {
  children: ReactNode;
}

export function AdminSessionProvider({ children }: AdminSessionProviderProps) {
  const router = useRouter();
  const [initialInventory, storeInventory] = useState<InventorySummary>();
  const [initialJournal, storeJournal] = useState<JournalPage>();
  const clearInventory = useCallback(() => {
    storeInventory(undefined);
    storeJournal(undefined);
  }, []);
  const [user, setUser] = useState<AdminUser | null>(null);
  const [isCheckingSession, setIsCheckingSession] = useState(true);
  const [sessionError, setSessionError] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;

    async function checkSession(initial = false) {
      try {
        const params = new URLSearchParams(window.location.search);
        const workspace =
          initial &&
          window.location.pathname === '/admin/equipos' &&
          !params.has('movimiento');
        const journal =
          workspace &&
          params.get('tab') === 'historial' &&
          !params.has('ficha');
        let firstPage: JournalPage | undefined;
        let summary: InventorySummary | undefined;
        const currentUser = await getCurrentAdminUser(
          workspace && !journal
            ? data => {
                summary = data;
              }
            : undefined,
          journal
            ? data => {
                firstPage = data;
              }
            : undefined,
        );
        if (!isMounted) return;

        storeInventory(summary);
        storeJournal(firstPage);
        if (!currentUser) {
          setUser(null);
          router.replace('/login');
          return;
        }

        setUser(currentUser);
        setSessionError(null);
        setIsCheckingSession(false);
      } catch {
        if (isMounted) {
          setSessionError(
            'No se pudo comprobar la sesión de GEMA. Intenta recargar la página.',
          );
          setIsCheckingSession(false);
        }
      }
    }

    void checkSession(true);
    function checkVisibleSession() {
      if (document.visibilityState === 'visible') void checkSession();
    }
    document.addEventListener('visibilitychange', checkVisibleSession);
    const sessionInterval = window.setInterval(checkVisibleSession, 60_000);

    return () => {
      isMounted = false;
      document.removeEventListener('visibilitychange', checkVisibleSession);
      window.clearInterval(sessionInterval);
    };
  }, [router]);

  async function handleSignOut() {
    await signOut();
    setUser(null);
    router.replace('/login');
  }

  return (
    <AdminSessionContext.Provider
      value={{
        user,
        initialInventory,
        initialJournal,
        clearInventory,
        isCheckingSession,
        sessionError,
        handleSignOut,
      }}>
      {children}
    </AdminSessionContext.Provider>
  );
}

export function useAdminSession() {
  const context = useContext(AdminSessionContext);

  if (!context) {
    throw new Error('useAdminSession must be used within AdminSessionProvider');
  }

  return context;
}
