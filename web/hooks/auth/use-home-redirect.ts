import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

import {
  getAdminStartPath,
  getCurrentAdminUser,
} from '@/services/auth/auth.service';

export function useHomeRedirect() {
  const router = useRouter();

  useEffect(() => {
    let isMounted = true;

    async function routeBySession() {
      const user = await getCurrentAdminUser(undefined, undefined, 'login');

      if (!isMounted) return;

      router.replace(user ? getAdminStartPath(user) : '/login');
    }

    void routeBySession();

    return () => {
      isMounted = false;
    };
  }, [router]);
}
