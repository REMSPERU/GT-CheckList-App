import type { JournalPage } from '@/services/admin/asset-activity.service';
import type { InventorySummary } from '@/app/admin/equipos/_inventory/types';
import { getSiteUrl, getSupabaseClient } from '@/lib/supabase-browser';
import type { AdminUser, AuthResult } from '@/types/auth';

export function getAdminStartPath(user?: AdminUser | null) {
  if (user?.canAudit) return '/admin/inmuebles';
  const role = user?.role;
  if (role === 'SUPERADMIN') return '/admin';
  if (role === 'PROVEEDOR') return '/admin/mantenimientos';
  return '/admin/checklist';
}

const TOKEN_REFRESH_MARGIN_MS = 60_000;

/** Obtiene un token vigente y lo renueva antes de que expire. */
export async function getAccessToken(forceRefresh = false): Promise<string> {
  const supabase = getSupabaseClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session?.access_token) throw new Error('Sesion no disponible');

  const expiresAt = session.expires_at ?? 0;
  const shouldRefresh =
    forceRefresh || expiresAt * 1000 - Date.now() < TOKEN_REFRESH_MARGIN_MS;

  if (!shouldRefresh) return session.access_token;

  const {
    data: { session: refreshedSession },
    error,
  } = await supabase.auth.refreshSession();

  if (error || !refreshedSession?.access_token) {
    throw new Error('Sesion expirada. Vuelve a iniciar sesion');
  }

  return refreshedSession.access_token;
}

/**
 * Ejecuta una solicitud autenticada y recupera una sesion que haya quedado
 * desactualizada entre la lectura local y la validacion del servidor.
 */
export async function fetchWithAuth(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  async function send(forceRefresh: boolean) {
    const headers = new Headers(init?.headers);
    headers.set(
      'Authorization',
      `Bearer ${await getAccessToken(forceRefresh)}`,
    );

    return fetch(input, { ...init, headers });
  }

  const response = await send(false);
  if (response.status !== 401) return response;

  return send(true);
}

// One navigation only. Never persist a profile or infer permissions from storage.
let handoff: { token: string; user: AdminUser; until: number } | undefined;
export function clearSessionHandoff() {
  handoff = undefined;
}

export async function getCurrentAdminUser(
  receive?: (inventory: InventorySummary) => void,
  receiveJournal?: (page: JournalPage) => void,
  navigation?: 'login' | 'enter',
): Promise<AdminUser | null> {
  const supabase = getSupabaseClient();
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session?.user) return null;
  const previous = handoff;
  clearSessionHandoff();
  if (
    navigation === 'enter' &&
    !receive &&
    !receiveJournal &&
    previous?.token === session.access_token &&
    previous.until > performance.now()
  )
    return previous.user;

  const response = await fetch(
    receiveJournal
      ? '/api/auth/session?initial=journal'
      : receive
        ? '/api/auth/session?initial=assets'
        : '/api/auth/session',
    {
      headers: { Authorization: `Bearer ${session.access_token}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
    },
  );
  if (response.status === 401 || response.status === 403) return null;
  if (!response.ok) throw new Error('No se pudo comprobar la sesión de GEMA.');
  const { user, inventory, journal } = (await response.json()) as {
    user: AdminUser;
    inventory?: InventorySummary;
    journal?: JournalPage;
  };
  if (navigation === 'login')
    handoff = {
      token: session.access_token,
      user,
      until: performance.now() + 8000,
    };
  if (inventory && user.role === 'SUPERADMIN') receive?.(inventory);
  if (journal && user.role === 'SUPERADMIN') receiveJournal?.(journal);
  return user;
}

export async function signInWithPassword(
  email: string,
  password: string,
): Promise<AuthResult> {
  const supabase = getSupabaseClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });

  return { errorMessage: error?.message ?? null };
}

export async function signUpWithPassword(
  email: string,
  password: string,
): Promise<AuthResult> {
  const supabase = getSupabaseClient();
  const { error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo: `${getSiteUrl()}/login`,
    },
  });

  return { errorMessage: error?.message ?? null };
}

export async function sendPasswordResetEmail(
  email: string,
): Promise<AuthResult> {
  const supabase = getSupabaseClient();
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${getSiteUrl()}/reset-password`,
  });

  return { errorMessage: error?.message ?? null };
}

export async function updateRecoveredPassword(
  password: string,
): Promise<AuthResult> {
  const supabase = getSupabaseClient();
  const { error } = await supabase.auth.updateUser({ password });

  if (error) return { errorMessage: error.message };

  await supabase.auth.signOut();
  return { errorMessage: null };
}

export async function signOut() {
  clearSessionHandoff();
  const supabase = getSupabaseClient();
  await supabase.auth.signOut({ scope: 'local' });
}
