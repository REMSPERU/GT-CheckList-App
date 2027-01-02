'use client';

import type { JournalPage } from '@/services/admin/asset-activity.service';
import type { InventorySummary } from '@/app/admin/equipos/_inventory/types';
import { useRouter, usePathname } from 'next/navigation';
import {
  createContext,
  useContext,
  useCallback,
  useRef,
  useEffect,
  useState,
  type ReactNode,
} from 'react';

import {
  clearSessionHandoff,
  fetchWithAuth,
  getCurrentAdminUser,
  signOut,
} from '@/services/auth/auth.service';
import type { AdminUser } from '@/types/auth';

interface AdminSessionContextValue {
  user: AdminUser | null;
  initialJournal?: JournalPage;
  initialInventory?: InventorySummary;
  clearInventory: () => void;
  isCheckingSession: boolean;
  sessionError: string | null;
  handleSignOut: () => Promise<void>;
  changeProfile: (role: AdminUser['role']) => Promise<void>;
}

const AdminSessionContext = createContext<AdminSessionContextValue | null>(
  null,
);

interface AdminSessionProviderProps {
  children: ReactNode;
}

export function AdminSessionProvider({ children }: AdminSessionProviderProps) {
  const router = useRouter();
  const path = usePathname();
  const requestId = useRef(0);
  const changing = useRef(false);
  const [moving, setMoving] = useState(false);
  if (moving && path === '/admin/inmuebles') setMoving(false);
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
      if (!isMounted || changing.current) return;
      const id = ++requestId.current;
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
          initial ? 'enter' : undefined,
        );
        if (!isMounted || id !== requestId.current) return;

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
        if (isMounted && id === requestId.current) {
          setSessionError(
            'No se pudo comprobar la sesión de GEMA. Intenta recargar la página.',
          );
          setIsCheckingSession(false);
        }
      }
    }

    function onSwitch(e: StorageEvent) {
      if (e.key === 'gema-profile-change')
        window.location.replace('/admin/inmuebles');
    }
    window.addEventListener('storage', onSwitch);
    queueMicrotask(() => void checkSession(true));
    function checkVisibleSession() {
      if (document.visibilityState === 'visible') void checkSession();
    }
    window.addEventListener('gema-assignments-updated', checkVisibleSession);
    document.addEventListener('visibilitychange', checkVisibleSession);
    const sessionInterval = window.setInterval(checkVisibleSession, 60_000);

    return () => {
      isMounted = false;
      window.removeEventListener('storage', onSwitch);
      window.removeEventListener(
        'gema-assignments-updated',
        checkVisibleSession,
      );
      document.removeEventListener('visibilitychange', checkVisibleSession);
      window.clearInterval(sessionInterval);
    };
  }, [router]);

  async function changeProfile(role: AdminUser['role']) {
    if (changing.current || !user) return;
    changing.current = true;
    requestId.current++;
    clearSessionHandoff();
    try {
      const res = await fetchWithAuth('/api/auth/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role }),
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) throw Error();
      const next: AdminUser = (await res.json()).user;
      if (next.id !== user.id || next.role !== role) throw Error();
      clearInventory();
      setUser(next);
      try {
        localStorage.setItem(
          'gema-profile-change',
          user.id + ':' + role + ':' + crypto.randomUUID(),
        );
      } catch {
        /* Storage may be disabled. */
      }
      if (path !== '/admin/inmuebles') setMoving(true);
      router.replace('/admin/inmuebles');
    } finally {
      changing.current = false;
    }
  }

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
        changeProfile,
        isCheckingSession:
          isCheckingSession || (moving && path !== '/admin/inmuebles'),
        sessionError,
        handleSignOut,
      }}>
      {children}
    </AdminSessionContext.Provider>
  );
}

export function notifyAssignmentChange() {
  window.dispatchEvent(new Event('gema-assignments-updated'));
}

export function useAdminSession() {
  const context = useContext(AdminSessionContext);

  if (!context) {
    throw new Error('useAdminSession must be used within AdminSessionProvider');
  }

  return context;
}
