'use client';

import type { FormEvent } from 'react';
import { AdminModal } from '@/components/ui/admin-modal';
import { Alert } from '@/components/ui/alert';
import type { AdminAccountAction, AdminUserRow } from '@/types/admin';

const inputClassName =
  'h-11 w-full rounded-lg border border-slate-300 px-3 text-sm text-slate-950 focus-visible:outline-2 focus-visible:outline-emerald-700';
const saveClassName =
  'min-h-10 rounded-lg bg-[#072e27] px-4 text-sm font-semibold text-white hover:bg-[#05221d] disabled:opacity-50';

export function AccountProfileModal({
  user,
  isSaving,
  error,
  onSave,
  onClose,
}: {
  user: AdminUserRow;
  isSaving: boolean;
  error: string | null;
  onSave: (input: AdminAccountAction) => Promise<boolean>;
  onClose: () => void;
}) {
  async function submitProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const didSave = await onSave({
      action: 'profile',
      profile: {
        firstName: String(form.get('firstName') ?? ''),
        lastName: String(form.get('lastName') ?? ''),
        username: String(form.get('username') ?? ''),
      },
    });
    if (didSave) onClose();
  }

  async function submitEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = String(new FormData(event.currentTarget).get('email') ?? '');
    if (email.trim().toLowerCase() === user.email.toLowerCase()) return;
    if (await onSave({ action: 'email', email })) onClose();
  }

  return (
    <AdminModal
      open
      title="Editar cuenta"
      description={user.email}
      onClose={() => {
        if (!isSaving) onClose();
      }}>
      <div className="grid max-h-[65vh] gap-5 overflow-auto px-6 py-5">
        <Alert>{error}</Alert>
        <form className="grid gap-3" onSubmit={submitProfile}>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1.5 text-sm font-medium text-slate-700">
              Nombre
              <input
                name="firstName"
                maxLength={120}
                defaultValue={user.first_name ?? ''}
                className={inputClassName}
              />
            </label>
            <label className="grid gap-1.5 text-sm font-medium text-slate-700">
              Apellido
              <input
                name="lastName"
                maxLength={120}
                defaultValue={user.last_name ?? ''}
                className={inputClassName}
              />
            </label>
          </div>
          <label className="grid gap-1.5 text-sm font-medium text-slate-700">
            Nombre de usuario
            <input
              name="username"
              maxLength={120}
              defaultValue={user.username ?? ''}
              className={inputClassName}
            />
          </label>
          <button
            type="submit"
            disabled={isSaving}
            className={`${saveClassName} justify-self-start`}>
            Guardar datos
          </button>
        </form>

        <form
          className="grid gap-3 border-t border-slate-200 pt-4"
          onSubmit={submitEmail}>
          <label className="grid gap-1.5 text-sm font-medium text-slate-700">
            Correo de acceso
            <input
              name="email"
              type="email"
              required
              maxLength={254}
              defaultValue={user.email}
              className={inputClassName}
            />
          </label>
          <p className="m-0 text-sm text-slate-600">
            Al cambiar el correo se cerrarán las sesiones de la cuenta y se
            usará la nueva dirección para entrar.
          </p>
          <button
            type="submit"
            disabled={isSaving}
            className={`${saveClassName} justify-self-start`}>
            Cambiar correo
          </button>
        </form>
      </div>
    </AdminModal>
  );
}
