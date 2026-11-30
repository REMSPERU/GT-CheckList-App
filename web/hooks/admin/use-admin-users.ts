import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { fetchWithAuth } from '@/services/auth/auth.service';
import type {
  AdminAccountAction,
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
import { normalizeSearchText } from '@/utils/search';

async function fetchAdminApi<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetchWithAuth(path, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...init?.headers,
    },
  });

  const payload = (await response.json()) as T & { error?: string };

  if (!response.ok) {
    throw new Error(payload.error ?? 'No se pudo completar la operacion');
  }

  return payload;
}

export function useAdminUsers() {
  const [companies, setCompanies] = useState<AdminProviderCompany[]>([]);
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [properties, setProperties] = useState<AdminPropertyRow[]>([]);
  const [accesses, setAccesses] = useState<AdminUserPropertyAccessRow[]>([]);
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [selectedPropertyId, setSelectedPropertyId] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<
    'all' | 'active' | 'inactive' | 'archived'
  >('all');
  const [history, setHistory] = useState<AdminAccountHistoryEntry[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingAccesses, setIsLoadingAccesses] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [generatedPassword, setGeneratedPassword] = useState<string | null>(
    null,
  );
  const accessRequest = useRef(0);

  const selectedUser = useMemo(
    () => users.find(user => user.id === selectedUserId) ?? null,
    [selectedUserId, users],
  );

  const filteredUsers = useMemo(() => {
    const query = normalizeSearchText(search);
    return users.filter(
      user =>
        Boolean(user.archived_at) === (status === 'archived') &&
        (status === 'all' || status === 'archived' || user.is_active === (status === 'active')) &&
        (!query ||
          [
            user.email,
            user.username,
            user.first_name,
            user.last_name,
            user.role,
          ].some(value => normalizeSearchText(value).includes(query))),
    );
  }, [search, status, users]);

  const availableProperties = useMemo(() => {
    const assignedIds = new Set(accesses.map(item => item.property_id));
    return properties.filter(property => !assignedIds.has(property.id));
  }, [accesses, properties]);

  const selectUser = useCallback(async (userId: string | null) => {
    const requestId = ++accessRequest.current;
    setSelectedUserId(userId);
    setSelectedPropertyId('');
    setAccesses([]);
    if (!userId) {
      setIsLoadingAccesses(false);
      return;
    }

    try {
      setErrorMessage(null);
      setIsLoadingAccesses(true);
      const data = await fetchAdminApi<{
        accesses: AdminUserPropertyAccessRow[];
      }>(`/api/admin/users/${userId}/properties`);

      if (accessRequest.current === requestId) setAccesses(data.accesses);
    } catch (error) {
      if (accessRequest.current !== requestId) return;
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'No se pudieron cargar accesos',
      );
    } finally {
      if (accessRequest.current === requestId) setIsLoadingAccesses(false);
    }
  }, []);

  async function manageAccount(userId: string, input: AdminAccountAction) {
    setErrorMessage(null);
    setIsSaving(true);
    try {
      const { user } = await fetchAdminApi<{ user: AdminUserRow | null }>(
        `/api/admin/users/${userId}`,
        { method: 'PATCH', body: JSON.stringify(input) },
      );
      if (user) {
        setUsers(current =>
          current.map(item => (item.id === userId ? user : item)),
        );
      } else {
        setUsers(current => current.filter(item => item.id !== userId));
      }
      if (
        selectedUserId === userId &&
        (input.action === 'archive' ||
          input.action === 'restore' ||
          user === null)
      ) {
        await selectUser(null);
      }
      return true;
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'No se pudo gestionar la cuenta.',
      );
      return false;
    } finally {
      setIsSaving(false);
    }
  }

  async function loadHistory() {
    setHistoryError(null);
    setIsLoadingHistory(true);
    try {
      const data = await fetchAdminApi<{ history: AdminAccountHistoryEntry[] }>(
        '/api/admin/users/history',
      );
      setHistory(data.history);
    } catch (error) {
      setHistoryError(
        error instanceof Error
          ? error.message
          : 'No se pudo cargar el historial.',
      );
    } finally {
      setIsLoadingHistory(false);
    }
  }

  function getAccountLabel(id: string) {
    const account = users.find(user => user.id === id);
    if (!account) return `Cuenta ${id.slice(0, 8)}`;
    return (
      [account.first_name, account.last_name].filter(Boolean).join(' ') ||
      account.username ||
      account.email
    );
  }

  useEffect(() => {
    let isCurrent = true;
    const requestCounter = accessRequest;
    void fetchAdminApi<{
      users: AdminUserRow[];
      properties: AdminPropertyRow[];
      companies: AdminProviderCompany[];
    }>('/api/admin/users')
      .then(data => {
        if (!isCurrent) return;
        setUsers(data.users);
        setCompanies(data.companies);
        setProperties(data.properties);
        void selectUser(data.users.find(user => !user.archived_at)?.id ?? null);
      })
      .catch(error => {
        if (isCurrent) {
          setErrorMessage(
            error instanceof Error
              ? error.message
              : 'No se pudieron cargar usuarios',
          );
        }
      })
      .finally(() => {
        if (isCurrent) setIsLoading(false);
      });
    return () => {
      isCurrent = false;
      ++requestCounter.current;
    };
  }, [selectUser]);

  async function updateRole(
    userId: string,
    role: AdminRole,
    companyId?: string,
  ) {
    try {
      setErrorMessage(null);
      setIsSaving(true);
      const data = await fetchAdminApi<{ user: AdminUserRow }>(
        `/api/admin/users/${userId}/role`,
        {
          method: 'PATCH',
          body: JSON.stringify({ role, companyId }),
        },
      );

      setUsers(current =>
        current.map(user => (user.id === userId ? data.user : user)),
      );
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : 'No se pudo actualizar el rol',
      );
    } finally {
      setIsSaving(false);
    }
  }

  async function createUser(input: AdminUserCreateInput) {
    try {
      setErrorMessage(null);
      setGeneratedPassword(null);
      setIsSaving(true);
      const data = await fetchAdminApi<{
        user: AdminUserRow;
        generatedPassword: string | null;
      }>('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify(input),
      });

      setUsers(current => [...current, data.user]);
      await selectUser(data.user.id);
      setGeneratedPassword(data.generatedPassword);
      return true;
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : 'No se pudo crear el usuario',
      );
      return false;
    } finally {
      setIsSaving(false);
    }
  }

  async function updatePassword(
    userId: string,
    input: AdminUserPasswordUpdateInput,
  ) {
    try {
      setErrorMessage(null);
      setGeneratedPassword(null);
      setIsSaving(true);
      const data = await fetchAdminApi<AdminUserPasswordResult>(
        `/api/admin/users/${userId}/password`,
        {
          method: 'PATCH',
          body: JSON.stringify(input),
        },
      );

      setGeneratedPassword(data.generatedPassword);
      return true;
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'No se pudo cambiar la contraseña',
      );
      return false;
    } finally {
      setIsSaving(false);
    }
  }

  async function assignSelectedProperty() {
    if (!selectedUserId || !selectedPropertyId) return;

    try {
      setErrorMessage(null);
      setIsSaving(true);
      const data = await fetchAdminApi<{
        accesses: AdminUserPropertyAccessRow[];
      }>(`/api/admin/users/${selectedUserId}/properties`, {
        method: 'POST',
        body: JSON.stringify({
          propertyId: selectedPropertyId,
        }),
      });

      setAccesses(data.accesses);
      setSelectedPropertyId('');
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : 'No se pudo asignar inmueble',
      );
    } finally {
      setIsSaving(false);
    }
  }

  async function removeAccess(propertyId: string) {
    if (!selectedUserId) return;

    try {
      setErrorMessage(null);
      setIsSaving(true);
      await fetchAdminApi(
        `/api/admin/users/${selectedUserId}/properties/${propertyId}`,
        {
          method: 'DELETE',
        },
      );

      setAccesses(current =>
        current.filter(item => item.property_id !== propertyId),
      );
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : 'No se pudo quitar el acceso',
      );
    } finally {
      setIsSaving(false);
    }
  }

  return {
    users: filteredUsers,
    companies,
    properties: availableProperties,
    assignableProperties: properties,
    accesses,
    selectedUser,
    selectedUserId,
    selectedPropertyId,
    search,
    status,
    history,
    historyError,
    isLoadingHistory,
    isLoading,
    isLoadingAccesses,
    isSaving,
    errorMessage,
    generatedPassword,
    clearGeneratedPassword: () => setGeneratedPassword(null),
    setSelectedUserId: selectUser,
    setSelectedPropertyId,
    setSearch,
    setStatus,
    manageAccount,
    loadHistory,
    getAccountLabel,
    updateRole,
    createUser,
    updatePassword,
    assignSelectedProperty,
    removeAccess,
  };
}
