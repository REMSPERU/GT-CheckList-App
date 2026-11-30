import type { SupabaseClient } from '@supabase/supabase-js';

import type {
  AdminAccountHistoryEntry,
  AdminPropertyRow,
  AdminUserCreateInput,
  AdminProviderCompany,
  AdminUserPasswordResult,
  AdminUserPasswordUpdateInput,
  AdminUserPropertyAccessRow,
  AdminUserRow,
} from '@/types/admin';
import type { AdminRole } from '@/types/auth';
import { PROVIDER_ROLE_AVAILABLE_FOR_ASSIGNMENT } from '../../../types/gema-role';

const USER_SELECT =
  'id, email, username, first_name, last_name, role, is_active, id_company, archived_at';

export async function getAdminUser(
  supabase: SupabaseClient,
  userId: string,
): Promise<AdminUserRow> {
  const { data, error } = await supabase
    .from('users')
    .select(USER_SELECT)
    .eq('id', userId)
    .single();
  if (error) throw error;
  return data as AdminUserRow;
}

export async function manageAdminAccount(
  supabase: SupabaseClient,
  actorId: string,
  userId: string,
  action:
    | 'profile'
    | 'email'
    | 'role'
    | 'activate'
    | 'deactivate'
    | 'revoke'
    | 'archive'
    | 'restore'
    | 'delete',
  values: Record<string, string | null> = {},
): Promise<void> {
  const { error } = await supabase.rpc('gema_manage_account', {
    p_actor: actorId,
    p_target: userId,
    p_action: action,
    p_values: values,
  });
  if (error) throw new Error(error.message);
}

export async function updateAdminAccountEmail(
  supabase: SupabaseClient,
  actorId: string,
  userId: string,
  email: string,
): Promise<void> {
  const account = await getAdminUser(supabase, userId);
  if (account.archived_at) throw new Error('ACCOUNT_ARCHIVED');

  const { data: current, error: lookupError } =
    await supabase.auth.admin.getUserById(userId);
  if (lookupError?.status === 404 || (!lookupError && !current.user)) {
    throw new Error('ACCOUNT_NOT_FOUND');
  }
  if (lookupError) throw lookupError;

  if (current.user.email?.toLowerCase() !== email) {
    // The Auth trigger synchronizes the email used by the GEMA profile.
    const { error } = await supabase.auth.admin.updateUserById(userId, {
      email,
    });
    if (error?.code === 'email_exists') throw new Error('ACCOUNT_EMAIL_IN_USE');
    if (error) throw error;
  }
  await manageAdminAccount(supabase, actorId, userId, 'email');
}

export async function recordAdminAccountAction(
  supabase: SupabaseClient,
  actorId: string,
  userId: string,
  action: 'create' | 'password' | 'assign_property' | 'remove_property',
): Promise<void> {
  const { error } = await supabase.from('gema_account_history').insert({
    actor_id: actorId,
    target_id: userId,
    action,
  });
  if (error) throw error;
}

export async function listAdminAccountHistory(
  supabase: SupabaseClient,
): Promise<AdminAccountHistoryEntry[]> {
  const { data, error } = await supabase
    .from('gema_account_history')
    .select('id, actor_id, target_id, action, occurred_at')
    .order('id', { ascending: false })
    .limit(50);
  if (error) throw error;
  return (data ?? []) as AdminAccountHistoryEntry[];
}

export const ADMIN_ROLE_OPTIONS: { label: string; value: AdminRole }[] = [
  { label: 'Técnico', value: 'TECNICO' },
  { label: 'Auditor', value: 'AUDITOR' },
  ...(PROVIDER_ROLE_AVAILABLE_FOR_ASSIGNMENT
    ? [{ label: 'Proveedor', value: 'PROVEEDOR' as const }]
    : []),
  { label: 'Supervisor', value: 'SUPERVISOR' },
  { label: 'Superadmin', value: 'SUPERADMIN' },
];

const PASSWORD_CHARACTERS =
  'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%*?';

export function generateRandomPassword(length = 16) {
  const values = new Uint32Array(length);
  crypto.getRandomValues(values);

  return Array.from(values, value =>
    PASSWORD_CHARACTERS.charAt(value % PASSWORD_CHARACTERS.length),
  ).join('');
}

function emptyToNull(value: string | null | undefined) {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function resolvePassword(input: AdminUserPasswordUpdateInput) {
  if (input.generatePassword) return generateRandomPassword();

  const password = input.password?.trim();
  if (!password) throw new Error('PASSWORD_REQUIRED');

  return password;
}

export async function listAdminUsers(
  supabase: SupabaseClient,
): Promise<AdminUserRow[]> {
  const { data, error } = await supabase
    .from('users')
    .select(USER_SELECT)
    .order('first_name', { ascending: true })
    .order('email', { ascending: true });

  if (error) throw error;

  return (data ?? []) as AdminUserRow[];
}

export async function listProviderCompanies(
  supabase: SupabaseClient,
): Promise<AdminProviderCompany[]> {
  if (!PROVIDER_ROLE_AVAILABLE_FOR_ASSIGNMENT) return [];
  const { data, error } = await supabase
    .from('company')
    .select('id, nombre')
    .order('nombre');
  if (error) throw error;
  return data ?? [];
}

export async function createAdminUser(
  supabase: SupabaseClient,
  input: AdminUserCreateInput,
  actorId: string,
): Promise<{ user: AdminUserRow; generatedPassword: string | null }> {
  const password = resolvePassword(input);
  const email = input.email.trim().toLowerCase();

  if (input.role === 'PROVEEDOR') {
    const { data: company, error } = await supabase
      .from('company')
      .select('id')
      .eq('id', input.companyId)
      .maybeSingle();
    if (error || !company)
      throw new Error('La empresa del proveedor no es válida');
  }

  const { data: authData, error: authError } =
    await supabase.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      ...(!input.isActive ? { ban_duration: '876000h' } : {}),
      user_metadata: {
        username: emptyToNull(input.username),
        first_name: emptyToNull(input.firstName),
        last_name: emptyToNull(input.lastName),
        role: input.role,
      },
    });

  if (authError) throw authError;
  if (!authData.user) throw new Error('AUTH_USER_NOT_CREATED');

  const userId = authData.user.id;
  const { error } = await supabase.rpc('gema_complete_account_creation', {
    p_actor: actorId,
    p_user: userId,
    p_property: input.propertyId ?? null,
    p_profile: {
      username: emptyToNull(input.username),
      first_name: emptyToNull(input.firstName),
      last_name: emptyToNull(input.lastName),
      role: input.role,
      id_company: input.role === 'PROVEEDOR' ? input.companyId : null,
      is_active: input.isActive,
    },
  });

  if (error) {
    // A database rejection rolls back the profile and assignment before Auth cleanup.
    if (error.code && !error.code.startsWith('PGRST')) {
      const { error: cleanupError } =
        await supabase.auth.admin.deleteUser(userId);
      if (cleanupError) {
        console.error(
          '[admin-users] Auth cleanup failed for',
          userId,
          cleanupError.code,
        );
        throw new Error(
          'No se completó el alta. Revisa la cuenta antes de reintentar.',
        );
      }
    }
    if (error.message === 'ACCOUNT_INVALID_PROPERTY') {
      throw new Error('El inmueble seleccionado ya no está disponible.');
    }
    throw new Error('No se pudo completar el alta de la cuenta.');
  }

  return {
    user: await getAdminUser(supabase, userId),
    generatedPassword: input.generatePassword ? password : null,
  };
}

export async function updateAdminUserPassword(
  supabase: SupabaseClient,
  userId: string,
  input: AdminUserPasswordUpdateInput,
): Promise<AdminUserPasswordResult> {
  const password = resolvePassword(input);
  const { error } = await supabase.auth.admin.updateUserById(userId, {
    password,
  });

  if (error) throw error;

  return { generatedPassword: input.generatePassword ? password : null };
}

export async function listAssignableProperties(
  supabase: SupabaseClient,
): Promise<AdminPropertyRow[]> {
  const { data, error } = await supabase
    .from('properties')
    .select(
      'id, code, name, address, city, is_active, maintenance_priority, image_url',
    )
    .eq('is_active', true)
    .order('name', { ascending: true })
    .limit(500);

  if (error) throw error;

  return (data ?? []) as unknown as AdminPropertyRow[];
}

export async function listUserPropertyAccess(
  supabase: SupabaseClient,
  userId: string,
): Promise<AdminUserPropertyAccessRow[]> {
  const { data, error } = await supabase
    .from('user_properties')
    .select(
      'id, user_id, property_id, property_role, expires_at, assigned_at, assignment_reason, properties(id, name, code)',
    )
    .eq('user_id', userId)
    .order('assigned_at', { ascending: false });

  if (error) throw error;

  return (data ?? []).map(item => {
    const property = Array.isArray(item.properties)
      ? item.properties[0]
      : item.properties;

    return {
      id: item.id,
      user_id: item.user_id,
      property_id: item.property_id,
      property_role: item.property_role,
      expires_at: item.expires_at,
      assigned_at: item.assigned_at,
      assignment_reason: item.assignment_reason,
      propertyName: property?.name ?? item.property_id,
      propertyCode: property?.code ?? null,
    };
  });
}

export async function assignUserToProperty(
  supabase: SupabaseClient,
  input: {
    userId: string;
    propertyId: string;
    propertyRole?: string | null;
    assignmentReason?: string | null;
    assignedBy: string;
  },
): Promise<void> {
  const now = new Date().toISOString();
  const { error } = await supabase.from('user_properties').upsert(
    {
      id: crypto.randomUUID(),
      user_id: input.userId,
      property_id: input.propertyId,
      property_role: input.propertyRole ?? null,
      assignment_reason: input.assignmentReason ?? null,
      assigned_by: input.assignedBy,
      assigned_at: now,
      updated_at: now,
    },
    { onConflict: 'user_id,property_id' },
  );

  if (error) throw error;
}

export async function unassignUserFromProperty(
  supabase: SupabaseClient,
  userId: string,
  propertyId: string,
): Promise<void> {
  const { error } = await supabase
    .from('user_properties')
    .delete()
    .eq('user_id', userId)
    .eq('property_id', propertyId);

  if (error) throw error;
}
