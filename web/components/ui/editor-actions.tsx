import type { ReactNode } from 'react';
import { LoadingSpinner } from './request-status';
import styles from './editor-actions.module.css';

interface EditorActionsProps {
  children?: ReactNode;
  cancel: () => void;
  submit?: () => void;
  form?: string;
  busy: boolean;
  disabled?: boolean;
  danger?: boolean;
  label?: string;
}

export function EditorActions({
  children,
  cancel,
  submit,
  form,
  busy,
  disabled,
  danger,
  label = 'Guardar cambios',
}: EditorActionsProps) {
  return (
    <div className={styles.actions}>
      {children}
      <div className={styles.controls}>
        <button type="button" onClick={cancel} disabled={busy}>
          Cancelar
        </button>
        <button
          type={submit ? 'button' : 'submit'}
          form={form}
          onClick={submit}
          disabled={busy || disabled}
          data-danger={danger}
          aria-busy={busy}>
          {busy ? (
            <>
              <LoadingSpinner />
              Guardando…
            </>
          ) : (
            label
          )}
        </button>
      </div>
    </div>
  );
}
