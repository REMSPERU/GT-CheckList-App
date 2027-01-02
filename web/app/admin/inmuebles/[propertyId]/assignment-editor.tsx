'use client';
import { EditorActions } from '@/components/ui/editor-actions';
import { useState, useRef } from 'react';
import { ArrowRight, Trash2 } from 'lucide-react';
import { AdminModal } from '@/components/ui/admin-modal';
import { SearchableSelect } from '@/components/ui/select-field';
import { Button } from '@/components/ui/button';
import type { Mutation } from '@/app/api/admin/property-info/directory';
import type { PropertyInfo } from '@/app/api/admin/property-info/schema';
import s from './property-information.module.css';

export type Account = {
  id: string;
  label: string;
  role: string;
  assigned: boolean;
  email: string;
};
interface Props {
  current?: PropertyInfo['people'][number];
  accounts: Account[];
  property: string;
  close: () => void;
  save: (change: Mutation) => Promise<void>;
}
export function AssignmentEditor({
  current,
  accounts,
  property,
  close,
  save,
}: Props) {
  const [role, setRole] = useState<'TECNICO' | 'AUDITOR'>(
    current?.role === 'Técnico' ? 'TECNICO' : 'AUDITOR',
  );
  const [selected, select] = useState('');
  const [remove, setRemove] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const choices = accounts.filter(u => u.role === role && !u.assigned);
  const next = choices.find(u => u.id === selected);
  async function apply() {
    if (lock.current || (!next && !remove)) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await save({
        action: 'assignment',
        role,
        assignment: current?.assignment ?? null,
        userId: remove ? null : selected,
      });
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const cancel = () => {
    if (!busy) {
      if (remove) setRemove(false);
      else close();
    }
  };
  return (
    <AdminModal
      appearance="editor"
      open
      title={
        remove
          ? 'Quitar asignación'
          : current
            ? 'Cambiar asignación'
            : 'Asignar al equipo'
      }
      onClose={cancel}
      maxWidthClassName="max-w-[510px]"
      footer={
        <EditorActions
          busy={busy}
          disabled={!remove && !next}
          cancel={cancel}
          submit={apply}
          danger={remove}
          label={
            remove ? 'Quitar asignación' : current ? 'Reemplazar' : 'Asignar'
          }>
          {current && !remove && (
            <Button
              variant="ghost"
              className="mr-auto !text-red-700"
              disabled={busy}
              onClick={() => setRemove(true)}>
              <Trash2 size={14} />
              Quitar
            </Button>
          )}
        </EditorActions>
      }>
      <div className={s.assignment}>
        <strong>{property}</strong>
        {!current && (
          <div className={s.switcher}>
            {(['AUDITOR', 'TECNICO'] as const).map(r => (
              <button
                key={r}
                disabled={busy}
                aria-pressed={role === r}
                onClick={() => {
                  setRole(r);
                  select('');
                  setError('');
                }}>
                {r === 'AUDITOR' ? 'Auditor' : 'Técnico'}
              </button>
            ))}
          </div>
        )}
        {!remove && (
          <SearchableSelect
            disabled={busy || !choices.length}
            ariaLabel="Cuenta de GEMA"
            placeholder={
              !choices.length
                ? 'Sin cuentas disponibles'
                : role === 'AUDITOR'
                  ? 'Buscar auditor'
                  : 'Buscar técnico'
            }
            value={selected}
            onChange={select}
            options={choices.map(u => ({
              value: u.id,
              label: u.label === u.email ? u.email : u.label + ' · ' + u.email,
              selectedLabel: u.label,
            }))}
          />
        )}
        {(current || next) && (
          <div className={s.impact}>
            {current && (
              <span>
                <small>
                  {next || remove
                    ? 'Deja de ser ' +
                      (role === 'AUDITOR' ? 'auditor' : 'técnico')
                    : 'Asignación actual'}
                </small>
                {current.name}
              </span>
            )}
            {current && next && !remove && <ArrowRight size={16} />}
            {next && !remove && (
              <span>
                <small>
                  {role === 'AUDITOR' ? 'Nuevo auditor' : 'Nuevo técnico'}
                </small>
                {next.label}
              </span>
            )}
          </div>
        )}
        {error && (
          <p role="alert" className="text-red-700">
            {error}
          </p>
        )}
      </div>
    </AdminModal>
  );
}
