'use client';

import { AuditSites } from './audit-sites';
import {
  ACCOUNT_HISTORY_LABELS,
  getUserName,
} from '@/modules/users/domain/account';

import { useUserActions } from '@/modules/users/hooks/use-user-actions';

import { SearchableSelect, SelectField } from '@/components/ui/select-field';
import { RequestStatus } from '@/components/ui/request-status';
import { Building2, History, KeyRound, UserCog, UserPlus } from 'lucide-react';
import { AdminTableShell } from '@/components/admin/admin-table-shell';
import { AccountProfileModal } from '@/components/admin/account-profile-modal';
import {
  AccountPasswordFields,
  GeneratedAccountPassword,
} from '@/components/admin/account-password-fields';
import { AdminModal } from '@/components/ui/admin-modal';
import { Alert } from '@/components/ui/alert';
import { ConfirmationDialog } from '@/components/ui/confirmation-dialog';
import { SearchInput } from '@/components/ui/search-input';
import { ADMIN_ROLE_OPTIONS } from '@/services/admin/users.service';
import { PROVIDER_ROLE_AVAILABLE_FOR_ASSIGNMENT } from '../../../../types/gema-role';
import type { AdminUserRow } from '@/types/admin';
import type { AdminRole } from '@/types/auth';
const historyDateFormat = new Intl.DateTimeFormat('es-PE', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'America/Lima',
});

const accountButton =
  'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-emerald-700 disabled:opacity-50';
const primaryButton =
  'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-[#072e27] px-4 text-sm font-semibold text-white hover:bg-[#05221d] focus-visible:outline-2 focus-visible:outline-emerald-700 disabled:opacity-50';

function getUserInitials(user: AdminUserRow) {
  return getUserName(user)
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map(part => part[0]?.toUpperCase())
    .join('');
}

export default function AdminUsersPage() {
  const {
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
  } = useUserActions();
  return (
    <main className="grid gap-5 px-6 lg:px-8 py-6">
      <ConfirmationDialog
        open={confirmation !== null}
        title={confirmation?.title ?? ''}
        description={confirmation?.description ?? ''}
        confirmLabel={confirmation?.confirmLabel ?? 'Confirmar'}
        variant={confirmation?.variant}
        isLoading={users.isSaving}
        onConfirm={() => void confirmPendingAction()}
        onCancel={() => setConfirmation(null)}
      />

      <AdminModal
        open={isCreateUserOpen}
        title="Nuevo usuario"
        description="Define el acceso inicial a GEMA."
        onClose={closeCreateUser}
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            {createdWithPassword ? (
              <button
                type="button"
                className={primaryButton}
                onClick={closeCreateUser}>
                Listo
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={users.isSaving}
                  onClick={closeCreateUser}
                  className={accountButton}>
                  Cancelar
                </button>
                <button
                  type="submit"
                  form="create-gema-user"
                  disabled={users.isSaving}
                  className={primaryButton}>
                  <UserPlus size={16} aria-hidden="true" />
                  {users.isSaving ? 'Creando…' : 'Crear usuario'}
                </button>
              </>
            )}
          </div>
        }>
        {createdWithPassword ? (
          <GeneratedAccountPassword password={createdWithPassword} />
        ) : (
          <form
            id="create-gema-user"
            onSubmit={event => void submitCreateUser(event)}
            className="grid gap-5">
            <Alert>{users.errorMessage}</Alert>
            <div className="grid grid-cols-2 gap-3 max-[640px]:grid-cols-1">
              <label className="grid gap-1.5 text-xs font-black uppercase tracking-wider text-slate-500">
                Correo
                <input
                  type="email"
                  required
                  value={email}
                  onChange={event => setEmail(event.target.value)}
                  className="h-11 rounded-2xl border border-slate-200 bg-white px-3.5 text-sm font-bold text-slate-900 outline-none transition focus:border-emerald-700 focus:ring-4 focus:ring-emerald-100"
                  placeholder="usuario@empresa.com"
                />
              </label>
              <label className="grid gap-1.5 text-xs font-black uppercase tracking-wider text-slate-500">
                Usuario
                <input
                  type="text"
                  value={username}
                  onChange={event => setUsername(event.target.value)}
                  className="h-11 rounded-2xl border border-slate-200 bg-white px-3.5 text-sm font-bold text-slate-900 outline-none transition focus:border-emerald-700 focus:ring-4 focus:ring-emerald-100"
                  placeholder="Opcional"
                />
              </label>
              <label className="grid gap-1.5 text-xs font-black uppercase tracking-wider text-slate-500">
                Nombre
                <input
                  type="text"
                  value={firstName}
                  onChange={event => setFirstName(event.target.value)}
                  className="h-11 rounded-2xl border border-slate-200 bg-white px-3.5 text-sm font-bold text-slate-900 outline-none transition focus:border-emerald-700 focus:ring-4 focus:ring-emerald-100"
                  placeholder="Nombre"
                />
              </label>
              <label className="grid gap-1.5 text-xs font-black uppercase tracking-wider text-slate-500">
                Apellido
                <input
                  type="text"
                  value={lastName}
                  onChange={event => setLastName(event.target.value)}
                  className="h-11 rounded-2xl border border-slate-200 bg-white px-3.5 text-sm font-bold text-slate-900 outline-none transition focus:border-emerald-700 focus:ring-4 focus:ring-emerald-100"
                  placeholder="Apellido"
                />
              </label>
              <label className="grid gap-1.5 text-xs font-black uppercase tracking-wider text-slate-500">
                Rol
                <SelectField
                  value={role}
                  onChange={v => setRole(v as AdminRole)}
                  ariaLabel="Rol"
                  options={ADMIN_ROLE_OPTIONS}
                />
              </label>
              {role === 'PROVEEDOR' ? (
                <label className="grid gap-1.5 text-xs font-black uppercase tracking-wider text-slate-500">
                  Empresa del proveedor
                  <SelectField
                    required
                    value={companyId}
                    onChange={v => setCompanyId(v)}
                    ariaLabel="Empresa del proveedor"
                    options={users.companies.map(c => ({
                      value: c.id,
                      label: c.nombre,
                    }))}
                    placeholder="Seleccionar empresa"
                  />
                </label>
              ) : null}
              <label className="grid gap-1.5 text-xs font-black uppercase tracking-wider text-slate-500">
                Estado
                <SelectField
                  value={isActive ? 'active' : 'inactive'}
                  onChange={v => setIsActive(v === 'active')}
                  ariaLabel="Estado"
                  options={[
                    { value: 'active', label: 'Activo' },
                    { value: 'inactive', label: 'Inactivo' },
                  ]}
                />
              </label>
              <label className="grid gap-1.5 text-xs font-semibold text-slate-700">
                Inmueble (opcional)
                <SelectField
                  value={initialPropertyId}
                  onChange={v => setInitialPropertyId(v)}
                  ariaLabel="Inmueble"
                  options={[
                    { value: '', label: 'Sin asignar' },
                    ...users.assignableProperties.map(p => ({
                      value: p.id,
                      label: p.name,
                    })),
                  ]}
                  searchable
                />
              </label>
            </div>

            <AccountPasswordFields
              automatic={generatePassword}
              password={password}
              disabled={users.isSaving}
              onModeChange={setGeneratePassword}
              onPasswordChange={setPassword}
            />
          </form>
        )}
      </AdminModal>

      <AdminModal
        open={isPasswordModalOpen}
        title="Cambiar contraseña"
        description={users.selectedUser?.email}
        maxWidthClassName="max-w-[560px]"
        onClose={closePasswordDialog}
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            {replacementPassword ? (
              <button
                type="button"
                className={primaryButton}
                onClick={closePasswordDialog}>
                Listo
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={users.isSaving}
                  onClick={closePasswordDialog}
                  className={accountButton}>
                  Cancelar
                </button>
                <button
                  type="submit"
                  form="change-gema-password"
                  disabled={users.isSaving || !users.selectedUser}
                  className={primaryButton}>
                  {users.isSaving ? 'Guardando…' : 'Guardar contraseña'}
                </button>
              </>
            )}
          </div>
        }>
        {replacementPassword ? (
          <GeneratedAccountPassword password={replacementPassword} />
        ) : (
          <form
            id="change-gema-password"
            onSubmit={event => void submitPassword(event)}
            className="grid gap-3">
            <Alert>{users.errorMessage}</Alert>
            <AccountPasswordFields
              automatic={generateReplacement}
              password={newPassword}
              disabled={users.isSaving}
              onModeChange={setGenerateReplacement}
              onPasswordChange={setNewPassword}
            />
          </form>
        )}
      </AdminModal>

      {isProfileOpen && users.selectedUser && (
        <AccountProfileModal
          key={users.selectedUser.id}
          user={users.selectedUser}
          error={users.errorMessage}
          isSaving={users.isSaving}
          onClose={() => setIsProfileOpen(false)}
          onSave={async input => {
            const account = users.selectedUser;
            if (!account) return false;
            const saved = await users.manageAccount(account.id, input);
            if (saved) {
              setAccountFeedback(ACCOUNT_HISTORY_LABELS[input.action]);
              if (input.action === 'email' && account.id === operator?.id)
                await handleSignOut();
            }
            return saved;
          }}
        />
      )}
      <AdminModal
        open={isHistoryOpen}
        title="Historial de cuentas"
        description="Últimos 50 cambios registrados en Usuarios."
        onClose={() => setIsHistoryOpen(false)}>
        <div className="max-h-[60vh] overflow-auto px-6 py-4">
          <Alert onRetry={users.loadHistory}>{users.historyError}</Alert>
          {users.isLoadingHistory ? (
            <p className="text-sm text-slate-600">
              <RequestStatus>Cargando historial…</RequestStatus>
            </p>
          ) : users.history.length === 0 ? (
            !users.historyError && (
              <p className="text-sm text-slate-600">
                Aún no hay cambios registrados.
              </p>
            )
          ) : (
            <ol className="m-0 divide-y divide-slate-100 p-0">
              {users.history.map(entry => (
                <li key={entry.id} className="grid gap-1 py-3 text-sm">
                  <div className="flex flex-wrap justify-between gap-2">
                    <strong className="text-slate-900">
                      {ACCOUNT_HISTORY_LABELS[entry.action] ?? entry.action}
                    </strong>
                    <time
                      className="text-slate-600"
                      dateTime={entry.occurred_at}>
                      {historyDateFormat.format(new Date(entry.occurred_at))}
                    </time>
                  </div>
                  <span className="text-slate-600">
                    {users.getAccountLabel(entry.target_id)} · Por{' '}
                    {users.getAccountLabel(entry.actor_id)}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>
      </AdminModal>
      {!isProfileOpen && <Alert>{users.errorMessage}</Alert>}
      <Alert variant="success">{accountFeedback}</Alert>

      <section className="grid min-h-0 grid-cols-[minmax(360px,520px)_minmax(420px,1fr)] gap-4 max-[1080px]:grid-cols-1">
        <AdminTableShell summary="Usuarios registrados" accent>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2.5 border-b border-slate-100 p-3 max-[620px]:grid-cols-1">
            <SearchInput
              placeholder="Buscar usuario, correo o rol"
              value={users.search}
              onChange={users.setSearch}
            />
            <button
              type="button"
              onClick={() => {
                setGeneratedPasswordScope(null);
                setIsCreateUserOpen(true);
              }}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-[#072e27] px-4 text-sm font-bold text-white shadow-xs border border-emerald-950/20 transition hover:bg-[#05221d]">
              <UserPlus size={17} />
              Nuevo usuario
            </button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-3 py-2">
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-600">
              Estado
              <SelectField
                value={users.status}
                onChange={v => users.setStatus(v as typeof users.status)}
                ariaLabel="Estado"
                options={[
                  { value: 'all', label: 'Activas e inactivas' },
                  { value: 'active', label: 'Activas' },
                  { value: 'inactive', label: 'Inactivas' },
                  { value: 'archived', label: 'Archivadas' },
                ]}
                compact
              />
            </label>
            <button
              type="button"
              onClick={() => {
                setIsHistoryOpen(true);
                void users.loadHistory();
              }}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2 text-sm font-semibold text-emerald-900 hover:bg-emerald-50">
              <History size={16} aria-hidden="true" /> Historial
            </button>
          </div>
          <div className="min-h-64 max-h-[calc(100dvh-15rem)] divide-y divide-slate-100 overflow-y-auto max-[1080px]:max-h-80">
            {users.isLoading && (
              <div className="grid min-h-[240px] place-items-center text-sm font-semibold text-slate-500">
                <RequestStatus centered>Cargando usuarios…</RequestStatus>
              </div>
            )}

            {!users.isLoading && users.users.length === 0 && (
              <div className="grid min-h-[180px] place-items-center text-sm font-semibold text-slate-500">
                No se encontraron usuarios.
              </div>
            )}

            {!users.isLoading &&
              users.users.map(user => {
                const isSelected = user.id === users.selectedUserId;

                return (
                  <button
                    aria-pressed={isSelected}
                    key={user.id}
                    type="button"
                    disabled={users.isSaving}
                    onClick={() => users.setSelectedUserId(user.id)}
                    className={`grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 text-left transition hover:bg-emerald-50/80 max-[620px]:grid-cols-1 ${
                      isSelected ? 'bg-emerald-50' : 'bg-transparent'
                    }`}>
                    <div className="flex min-w-0 items-center gap-3">
                      <div
                        className={`grid h-11 w-11 shrink-0 place-items-center rounded-2xl text-xs font-black ${
                          isSelected
                            ? 'bg-emerald-100 text-emerald-900'
                            : 'bg-slate-100 text-slate-600'
                        }`}>
                        {getUserInitials(user) || <UserCog size={18} />}
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-slate-950">
                          {getUserName(user)}
                        </p>
                        {getUserName(user) !== user.email && (
                          <p className="truncate text-xs text-slate-600">
                            {user.email}
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap justify-end gap-1.5 max-[620px]:justify-start">
                      <span className="rounded-md bg-slate-100 px-2 py-1 text-xs font-medium text-slate-700">
                        {ADMIN_ROLE_OPTIONS.find(
                          option => option.value === user.role,
                        )?.label ?? user.role}
                      </span>
                      <span
                        className={`rounded-md px-2 py-1 text-xs font-medium ${
                          user.is_active
                            ? 'bg-emerald-50 text-emerald-800'
                            : 'bg-slate-100 text-slate-500'
                        }`}>
                        {user.archived_at
                          ? 'Archivada'
                          : user.is_active
                            ? 'Activo'
                            : 'Inactivo'}
                      </span>
                    </div>
                  </button>
                );
              })}
          </div>
        </AdminTableShell>

        <aside className="min-w-0 self-start">
          <AdminTableShell summary="Detalle y accesos">
            {selectedAccount?.archived_at ? (
              <section className="space-y-3 px-4 py-4 sm:px-5">
                <h2 className="text-lg font-semibold text-slate-950">
                  {getUserName(selectedAccount)}
                </h2>
                <p className="m-0 text-sm text-slate-600">
                  Cuenta archivada. Su historial y accesos asignados se
                  conservan con el inicio de sesión bloqueado.
                </p>
                <button
                  type="button"
                  disabled={users.isSaving}
                  onClick={() => requestAccountAction('restore')}
                  className={accountButton}>
                  Restaurar cuenta
                </button>
              </section>
            ) : selectedAccount ? (
              <div className="divide-y divide-slate-100">
                <header className="flex flex-wrap items-start justify-between gap-3 px-4 py-4 sm:px-5">
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <div className="grid size-11 shrink-0 place-items-center rounded-xl bg-emerald-50 text-sm font-semibold text-emerald-900">
                      {getUserInitials(selectedAccount) || (
                        <UserCog size={18} aria-hidden="true" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <h2 className="m-0 break-all text-[1.05rem] font-semibold leading-tight text-slate-950">
                        {getUserName(selectedAccount)}
                      </h2>
                      {getUserName(selectedAccount) !==
                        selectedAccount.email && (
                        <p className="mt-1 break-all text-sm text-slate-600">
                          {selectedAccount.email}
                        </p>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={users.isSaving}
                    onClick={() => {
                      setAccountFeedback(null);
                      setIsProfileOpen(true);
                    }}
                    className={accountButton}>
                    Editar datos
                  </button>
                </header>

                <section className="grid gap-3 px-4 py-4 sm:px-5">
                  <h3 className="m-0 text-sm font-semibold text-slate-900">
                    Rol y permisos
                  </h3>
                  <label className="grid gap-1.5 text-xs font-medium text-slate-600">
                    Rol
                    <SelectField
                      value={selectedAccount.role}
                      disabled={users.isSaving}
                      onChange={v => requestRoleChange(v as AdminRole)}
                      ariaLabel="Rol"
                      options={ADMIN_ROLE_OPTIONS}
                    />
                  </label>
                  {PROVIDER_ROLE_AVAILABLE_FOR_ASSIGNMENT &&
                    (selectedAccount.role === 'PROVEEDOR' ||
                      editingProvider) && (
                      <div className="grid gap-2">
                        <label className="grid gap-1.5 text-xs font-medium text-slate-600">
                          Empresa del proveedor
                          <SelectField
                            value={
                              editingProvider?.companyId ??
                              selectedAccount.id_company ??
                              ''
                            }
                            onChange={v =>
                              setProviderEdit({
                                userId: selectedAccount.id,
                                companyId: v,
                              })
                            }
                            ariaLabel="Empresa del proveedor"
                            options={[
                              { value: '', label: 'Seleccionar empresa' },
                              ...users.companies.map(c => ({
                                value: c.id,
                                label: c.nombre,
                              })),
                            ]}
                            searchable
                          />
                        </label>
                        <button
                          type="button"
                          disabled={
                            !editingProvider?.companyId || users.isSaving
                          }
                          onClick={() =>
                            requestRoleChange(
                              'PROVEEDOR',
                              editingProvider?.companyId,
                            )
                          }
                          className={`${accountButton} justify-self-start`}>
                          Guardar proveedor
                        </button>
                      </div>
                    )}
                </section>

                {['SUPERADMIN', 'SUPERVISOR'].includes(
                  selectedAccount.role,
                ) && (
                  <AuditSites
                    key={selectedAccount.id}
                    user={selectedAccount.id}
                    sites={users.assignableProperties}
                  />
                )}
                <section className="grid gap-3 px-4 py-4 sm:px-5">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="m-0 text-sm font-semibold text-slate-900">
                      Inmuebles asignados
                    </h3>
                    <span className="text-xs tabular-nums text-slate-600">
                      {users.accesses.length} asignados
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="min-w-36 flex-1">
                      <SearchableSelect
                        clearable
                        value={users.selectedPropertyId}
                        options={propertyOptions}
                        placeholder="Buscar inmueble"
                        ariaLabel="Buscar inmueble para asignar"
                        disabled={users.isSaving}
                        onChange={users.setSelectedPropertyId}
                      />
                    </div>
                    <button
                      type="button"
                      disabled={!users.selectedPropertyId || users.isSaving}
                      onClick={requestAssignProperty}
                      className={accountButton}>
                      Asignar
                    </button>
                  </div>
                  {users.isLoadingAccesses ? (
                    <p className="m-0 text-sm text-slate-600">
                      <RequestStatus>Cargando accesos…</RequestStatus>
                    </p>
                  ) : users.accesses.length === 0 ? (
                    <p className="m-0 text-sm text-slate-600">
                      Este usuario no tiene inmuebles asignados.
                    </p>
                  ) : (
                    <ul className="m-0 divide-y divide-slate-100 rounded-lg border border-slate-200 p-0">
                      {users.accesses.map(access => (
                        <li
                          key={access.id}
                          className="flex items-center gap-2.5 px-3 py-2">
                          <Building2
                            size={17}
                            aria-hidden="true"
                            className="shrink-0 text-emerald-700"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="break-words text-sm font-medium text-slate-900">
                              {access.propertyName}
                            </p>
                            {access.propertyCode && (
                              <p className="text-xs text-slate-600">
                                {access.propertyCode}
                              </p>
                            )}
                          </div>
                          <button
                            type="button"
                            disabled={users.isSaving}
                            onClick={() => requestRemoveAccess(access)}
                            className="min-h-8 shrink-0 rounded-md px-2 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50">
                            Quitar
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>

                <section className="grid gap-3 px-4 py-4 sm:px-5">
                  <h3 className="m-0 text-sm font-semibold text-slate-900">
                    Seguridad de la cuenta
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={users.isSaving}
                      onClick={() => {
                        setGeneratedPasswordScope(null);
                        users.clearGeneratedPassword();
                        setGenerateReplacement(true);
                        setNewPassword('');
                        setIsPasswordModalOpen(true);
                      }}
                      className={accountButton}>
                      <KeyRound size={15} aria-hidden="true" /> Cambiar
                      contraseña
                    </button>
                    <button
                      type="button"
                      disabled={users.isSaving}
                      onClick={() => requestAccountAction('revoke')}
                      className={accountButton}>
                      Cerrar sesiones
                    </button>
                  </div>
                  {selectedAccount.id !== operator?.id && (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={users.isSaving}
                        onClick={() =>
                          requestAccountAction(
                            selectedAccount.is_active
                              ? 'deactivate'
                              : 'activate',
                          )
                        }
                        className={accountButton}>
                        {selectedAccount.is_active
                          ? 'Desactivar cuenta'
                          : 'Reactivar cuenta'}
                      </button>
                      {!selectedAccount.is_active && (
                        <button
                          type="button"
                          disabled={users.isSaving}
                          onClick={() => requestAccountAction('archive')}
                          className={accountButton}>
                          Archivar cuenta
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={users.isSaving}
                        onClick={() => requestAccountAction('delete')}
                        className="min-h-9 rounded-lg px-3 text-sm font-medium text-red-700 hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-red-600 disabled:opacity-50">
                        Eliminar cuenta
                      </button>
                    </div>
                  )}
                </section>
              </div>
            ) : (
              <p className="m-0 px-5 py-6 text-sm text-slate-600">
                Selecciona un usuario para ver sus datos y accesos.
              </p>
            )}
          </AdminTableShell>
        </aside>
      </section>
    </main>
  );
}
