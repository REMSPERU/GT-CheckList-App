'use client';

import { useRouter } from 'next/navigation';
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';

import { getCurrentAdminUser, signOut } from '@/services/auth/auth.service';
import type { AdminUser } from '@/types/auth';

interface AdminSessionContextValue {
  user: AdminUser | null;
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
  const [user, setUser] = useState<AdminUser | null>(null);
  const [isCheckingSession, setIsCheckingSession] = useState(true);
  const [sessionError, setSessionError] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;

    async function checkSession() {
      try {
        const currentUser = await getCurrentAdminUser();
        if (!isMounted) return;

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

    void checkSession();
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
      value={{ user, isCheckingSession, sessionError, handleSignOut }}>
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
