import { RequestStatus } from '@/components/ui/request-status';
import { useId, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { getSupabaseClient } from '@/lib/supabase-browser';
import s from './checklist-settings.module.css';

export function RemoveChecklistSetting({
  propertyId,
  kind,
  target,
  name,
  version,
  onRemoved,
}: {
  propertyId: string;
  kind: 'room' | 'template';
  target: string;
  name: string;
  version: number;
  onRemoved: (message: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [hint, setHint] = useState('');
  const label = kind === 'room' ? 'cuarto' : 'plantilla';
  async function open() {
    setError('');
    const modal = dialog.current!;
    modal.showModal();
    if (kind === 'room') {
      setHint(
        'Los activos seguirán en el inventario y se conservarán las respuestas.',
      );
      return;
    }
    setHint('');
    try {
      const { data, error } = await getSupabaseClient()
        .from('preguntas_equipamento')
        .select('id')
        .eq('equipamento_id', target)
        .eq('activa', true)
        .limit(1);
      if (error) throw error;
      setHint(
        (data.length
          ? 'Se volverá a usar la plantilla general.'
          : 'Este tipo de activo quedará sin plantilla.') +
          ' Se conservarán las respuestas.',
      );
    } catch {
      setError('No se pudo verificar la plantilla general.');
    }
  }
  async function remove() {
    if (busy || !hint) return;
    setBusy(true);
    setError('');
    try {
      const { data, error } = await getSupabaseClient().rpc(
        'archive_checklist_configuration',
        {
          p_property: propertyId,
          p_kind: kind,
          p_target: target,
          p_version: version,
        },
      );
      if (error) {
        setError(
          error.code === 'P0001'
            ? error.message
            : 'No se pudo eliminar. Vuelve a intentarlo.',
        );
        return;
      }
      dialog.current?.close();
      onRemoved(data);
    } catch {
      setError('No se pudo eliminar. Vuelve a intentarlo.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <button
        type="button"
        className={s.remove}
        title={'Eliminar ' + label}
        aria-label={'Eliminar ' + label}
        onClick={() => void open()}>
        <Trash2 size={16} />
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={id}
        className={s.confirmRemoval}
        onCancel={e => {
          if (busy) e.preventDefault();
        }}>
        <h2 id={id}>
          ¿Eliminar{' '}
          {kind === 'room' ? 'el cuarto' : 'la plantilla del inmueble'}?
        </h2>
        <strong>{name}</strong>
        <p>
          {hint ||
            (!error ? (
              <RequestStatus>Consultando plantilla…</RequestStatus>
            ) : (
              ''
            ))}
        </p>
        {error && <p role="alert">{error}</p>}
        <div>
          <button
            className={s.line}
            type="button"
            disabled={busy}
            onClick={() => dialog.current?.close()}>
            Cancelar
          </button>
          <button
            type="button"
            disabled={busy || !hint}
            onClick={() => void remove()}>
            {busy ? 'Eliminando…' : 'Eliminar ' + label}
          </button>
        </div>
      </dialog>
    </>
  );
}
