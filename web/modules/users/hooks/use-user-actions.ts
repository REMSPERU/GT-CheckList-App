'use client';

import {
  ACCOUNT_HISTORY_LABELS,
  getUserName,
} from '@/modules/users/domain/account';

import { useState, type FormEvent } from 'react';

import { useAdminUsers } from '@/hooks/admin/use-admin-users';
import { useAdminSession } from '@/hooks/auth/use-admin-session';
import { ADMIN_ROLE_OPTIONS } from '@/services/admin/users.service';
import type { AdminUserPropertyAccessRow } from '@/types/admin';
import type { AdminRole } from '@/types/auth';

interface PendingConfirmation {
  title: string;
  description: string;
  confirmLabel: string;
  variant?: 'default' | 'danger';
  onConfirm: () => Promise<void>;
}

type GeneratedPasswordScope = 'create' | 'password' | null;

export function useUserActions() {
  const users = useAdminUsers();
  const { user: operator, handleSignOut } = useAdminSession();
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [accountFeedback, setAccountFeedback] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<PendingConfirmation | null>(
    null,
  );
  const [isCreateUserOpen, setIsCreateUserOpen] = useState(false);
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const [generatedPasswordScope, setGeneratedPasswordScope] =
    useState<GeneratedPasswordScope>(null);
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [role, setRole] = useState<AdminRole>('TECNICO');
  const [companyId, setCompanyId] = useState('');
  const [initialPropertyId, setInitialPropertyId] = useState('');
  const [providerEdit, setProviderEdit] = useState<{
    userId: string;
    companyId: string;
  } | null>(null);
  const editingProvider =
    providerEdit?.userId === users.selectedUser?.id ? providerEdit : null;
  const [isActive, setIsActive] = useState(true);
  const [password, setPassword] = useState('');
  const [generatePassword, setGeneratePassword] = useState(true);
  const [newPassword, setNewPassword] = useState('');
  const [generateReplacement, setGenerateReplacement] = useState(true);
  const propertyOptions = users.properties.map(property => ({
    value: property.id,
    label: property.name,
  }));

  function resetCreateForm() {
    setEmail('');
    setUsername('');
    setFirstName('');
    setLastName('');
    setRole('TECNICO');
    setCompanyId('');
    setInitialPropertyId('');
    setIsActive(true);
    setPassword('');
    setGeneratePassword(true);
  }

  function requestRoleChange(role: AdminRole, providerCompanyId?: string) {
    const user = users.selectedUser;
    if (!user || (role === user.role && !providerCompanyId)) return;
    if (role === 'PROVEEDOR' && !providerCompanyId) {
      setProviderEdit({ userId: user.id, companyId: user.id_company ?? '' });
      return;
    }

    const roleLabel =
      ADMIN_ROLE_OPTIONS.find(option => option.value === role)?.label ?? role;

    setConfirmation({
      title: 'Confirmar cambio de rol',
      description: `Estas seguro que quieres cambiar el rol de ${getUserName(user)} a ${roleLabel}?`,
      confirmLabel: 'Cambiar rol',
      onConfirm: () => users.updateRole(user.id, role, providerCompanyId),
    });
  }

  function requestAssignProperty() {
    if (!users.selectedUser || !users.selectedPropertyId) return;

    const property = users.properties.find(
      item => item.id === users.selectedPropertyId,
    );

    setConfirmation({
      title: 'Confirmar asignacion',
      description: `Estas seguro que quieres asignar ${property?.name ?? 'este inmueble'} a ${getUserName(users.selectedUser)}?`,
      confirmLabel: 'Asignar',
      onConfirm: users.assignSelectedProperty,
    });
  }

  function requestRemoveAccess(access: AdminUserPropertyAccessRow) {
    if (!users.selectedUser) return;

    setConfirmation({
      title: 'Confirmar retiro de acceso',
      description: `Estas seguro que quieres quitar ${access.propertyName} de ${getUserName(users.selectedUser)}?`,
      confirmLabel: 'Quitar',
      variant: 'danger',
      onConfirm: () => users.removeAccess(access.property_id),
    });
  }

  function requestAccountAction(
    action:
      | 'activate'
      | 'deactivate'
      | 'revoke'
      | 'delete'
      | 'archive'
      | 'restore',
  ) {
    const account = users.selectedUser;
    if (!account) return;
    const name = getUserName(account);
    const copy = {
      activate: {
        label: 'Reactivar cuenta',
        description: `${name} recuperará el acceso con sus permisos actuales.`,
      },
      deactivate: {
        label: 'Desactivar cuenta',
        description: `Se bloqueará el acceso de ${name}, se cerrarán sus sesiones y se conservará su historial.`,
      },
      revoke: {
        label: 'Cerrar sesiones',
        description: `${name} deberá iniciar sesión nuevamente en sus dispositivos.`,
      },
      delete: {
        label: 'Eliminar cuenta',
        description: `Eliminar a ${name} es permanente. Solo se permite cuando la cuenta no tiene actividad ni registros asociados.`,
      },
      archive: {
        label: 'Archivar cuenta',
        description: `La cuenta de ${name} pasará a Archivadas. Se conservarán su historial y autoría.`,
      },
      restore: {
        label: 'Restaurar cuenta',
        description: `La cuenta de ${name} volverá a Inactivas con el acceso bloqueado.`,
      },
    }[action];

    setAccountFeedback(null);
    setConfirmation({
      title: copy.label,
      description: copy.description,
      confirmLabel: copy.label,
      variant:
        action === 'activate' || action === 'restore' ? 'default' : 'danger',
      onConfirm: async () => {
        if (await users.manageAccount(account.id, { action })) {
          setAccountFeedback(ACCOUNT_HISTORY_LABELS[action]);
          if (action === 'revoke' && account.id === operator?.id)
            await handleSignOut();
        }
      },
    });
  }

  async function confirmPendingAction() {
    const pendingConfirmation = confirmation;
    if (!pendingConfirmation) return;

    await pendingConfirmation.onConfirm();
    setConfirmation(null);
  }

  async function submitCreateUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setGeneratedPasswordScope(null);

    const wasCreated = await users.createUser({
      email,
      username,
      firstName,
      lastName,
      role,
      companyId: role === 'PROVEEDOR' ? companyId : null,
      propertyId: initialPropertyId || null,
      isActive,
      password,
      generatePassword,
    });

    if (!wasCreated) return;

    resetCreateForm();

    if (generatePassword) {
      setGeneratedPasswordScope('create');
      return;
    }

    setIsCreateUserOpen(false);
  }

  function closeCreateUser() {
    if (users.isSaving) return;
    setIsCreateUserOpen(false);
    setGeneratedPasswordScope(null);
    users.clearGeneratedPassword();
    resetCreateForm();
  }

  function closePasswordDialog() {
    if (users.isSaving) return;
    setIsPasswordModalOpen(false);
    setGeneratedPasswordScope(null);
    setNewPassword('');
    users.clearGeneratedPassword();
  }

  async function submitPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!users.selectedUser) return;

    const updated = await users.updatePassword(users.selectedUser.id, {
      generatePassword: generateReplacement,
      password: newPassword,
    });
    if (!updated) return;

    setNewPassword('');
    if (generateReplacement) {
      setGeneratedPasswordScope('password');
    } else {
      setIsPasswordModalOpen(false);
      setAccountFeedback('Contraseña actualizada.');
    }
  }

  const createdWithPassword =
    generatedPasswordScope === 'create' && users.generatedPassword;
  const selectedAccount = users.selectedUser;
  const replacementPassword =
    generatedPasswordScope === 'password' && users.generatedPassword;

  return {
    account: {
      users,
      operator,
      handleSignOut,
      isProfileOpen,
      setIsProfileOpen,
      isHistoryOpen,
      setIsHistoryOpen,
      accountFeedback,
      setAccountFeedback,
      confirmation,
      setConfirmation,
      requestRoleChange,
      requestAssignProperty,
      requestRemoveAccess,
      requestAccountAction,
      confirmPendingAction,
      selectedAccount,
    },
    passwordForm: {
      isPasswordModalOpen,
      setIsPasswordModalOpen,
      setGeneratedPasswordScope,
      newPassword,
      setNewPassword,
      generateReplacement,
      setGenerateReplacement,
      closePasswordDialog,
      submitPassword,
    },
    creation: {
      isCreateUserOpen,
      setIsCreateUserOpen,
      email,
      setEmail,
      username,
      setUsername,
      firstName,
      setFirstName,
      lastName,
      setLastName,
      role,
      setRole,
      companyId,
      setCompanyId,
      initialPropertyId,
      setInitialPropertyId,
      setProviderEdit,
      editingProvider,
      isActive,
      setIsActive,
      password,
      setPassword,
      generatePassword,
      setGeneratePassword,
      propertyOptions,
      submitCreateUser,
      closeCreateUser,
      createdWithPassword,
      replacementPassword,
    },
  };
}
