'use client';
import { useLayoutEffect, useId, useRef, useState } from 'react';
import { Check, ChevronsUpDown, LoaderCircle } from 'lucide-react';
import { useAdminSession } from '@/hooks/auth/use-admin-session';
import type { AdminUser } from '@/types/auth';

export function ProfileSwitcher({
  user,
  name,
  label,
}: {
  user: AdminUser;
  name: string;
  label: string;
}) {
  const { changeProfile } = useAdminSession();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLUListElement>(null);
  const id = useId();
  useLayoutEffect(() => {
    if (!open) return;
    const outside = (e: Event) => {
      if (
        e.target instanceof Node &&
        !panel.current?.contains(e.target) &&
        !trigger.current?.contains(e.target)
      )
        setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      close();
    };
    document.addEventListener('keydown', escape, true);
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    panel.current?.querySelector('button')?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener('keydown', escape, true);
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
    };
  }, [open]);
  function close() {
    setOpen(false);
    trigger.current?.focus();
  }
  async function choose(role: AdminUser['role']) {
    if (pending) return;
    if (role === user.role) {
      close();
      return;
    }
    setPending(true);
    setFailed(false);
    try {
      await changeProfile(role);
    } catch {
      setFailed(true);
      setPending(false);
    }
  }
  return (
    <>
      <button
        ref={trigger}
        className="gn-switch"
        aria-label={'Cambiar perfil · ' + label}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => {
          setFailed(false);
          setOpen(!open);
        }}
        title="Cambiar perfil">
        <span>
          {name}
          <small>{pending ? 'Cambiando…' : label}</small>
        </span>
        {pending ? (
          <LoaderCircle className="animate-spin" size={15} />
        ) : (
          <ChevronsUpDown size={15} />
        )}
      </button>
      {open && (
        <ul
          id={id}
          ref={panel}
          aria-label="Cambiar perfil"
          className="gn-profiles"
          onKeyDown={e => {
            if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
              e.preventDefault();
              const items = Array.from(
                e.currentTarget.querySelectorAll('button'),
              );
              items.find(item => item !== document.activeElement)?.focus();
            }
          }}>
          <li className="gn-profile-title">Cambiar perfil</li>
          {([user.primaryRole, 'AUDITOR'] as const).map(
            role =>
              role && (
                <li key={role}>
                  <button
                    type="button"
                    aria-pressed={role === user.role}
                    aria-disabled={pending}
                    onClick={() => choose(role)}>
                    <span>
                      {role === 'SUPERADMIN'
                        ? 'Superadministrador'
                        : role === 'SUPERVISOR'
                          ? 'Supervisor'
                          : 'Auditor'}
                      <small>
                        {role === 'AUDITOR'
                          ? 'Inmuebles asignados'
                          : 'Todos los inmuebles'}
                      </small>
                    </span>
                    {role === user.role ? (
                      <Check size={16} />
                    ) : pending ? (
                      <LoaderCircle size={16} className="animate-spin" />
                    ) : null}
                  </button>
                </li>
              ),
          )}
          {failed && (
            <li role="alert">No se pudo cambiar. Inténtalo de nuevo.</li>
          )}
        </ul>
      )}
    </>
  );
}
