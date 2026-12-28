'use client';
import { useState, useRef, useEffect } from 'react';
import { ArrowRight, X } from 'lucide-react';
import { getSupabaseClient } from '@/lib/supabase-browser';
import { UBICACION_OPTIONS } from '@/lib/ubicacion';
import { updateAdminEquipment } from '@/services/admin/equipments.service';
import type { AdminEquipmentDetailRow as Asset } from '@/types/admin';
import { EditAssetFields } from '@/app/admin/equipos/nuevo/_form/technical';
import { detail, identity, specs, typeOf } from './equipment-detail/fields';
import s from './equipment-detail/styles.module.css';
export function EquipmentForm({
  asset,
  apply,
  close,
}: {
  asset: Asset;
  apply: (a: Asset) => void;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);
  const [next, change] = useState(asset);
  const before: Record<string, string> = {
      ...identity(asset),
      ...specs(asset),
    },
    after: Record<string, string> = { ...identity(next), ...specs(next) };
  const modified = Array.from(
    new Set([...Object.keys(before), ...Object.keys(after)]),
  ).filter(k => before[k] !== after[k]);
  const dirty =
    !!modified.length ||
    JSON.stringify(detail(next)) !== JSON.stringify(detail(asset));
  async function submit() {
    if (saving || !dirty) return;
    setSaving(true);
    setProblem('');
    try {
      const result = await updateAdminEquipment(
        getSupabaseClient(),
        asset,
        next,
      );
      apply(result);
    } catch (err) {
      setProblem(
        err instanceof Error ? err.message : 'No se pudo guardar el activo.',
      );
      setSaving(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      aria-label="Editar activo"
      className={s.drawer}
      onCancel={ev => {
        ev.preventDefault();
        if (!saving) close();
      }}>
      <form
        className={s.editor}
        onSubmit={ev => {
          ev.preventDefault();
          void submit();
        }}>
        <fieldset disabled={saving} className={s.inputs}>
          <div className={s.caption}>
            <h2>Editar activo</h2>{' '}
            <button type="button" onClick={close} aria-label="Cerrar">
              <X size={18} />
            </button>
          </div>

          <div className={s.mini}>
            {asset.codigo} · {asset.equipmentName}
          </div>

          <div className={s.identify}>
            <label>
              Código
              <input
                required
                maxLength={50}
                value={next.codigo ?? ''}
                pattern={
                  asset.codigo === next.codigo
                    ? undefined
                    : '[A-Z0-9]+(-[A-Z0-9]+)+'
                }
                title="Usa letras mayúsculas y números separados por guiones"
                onChange={ev =>
                  change({
                    ...next,
                    codigo: ev.target.value.trim().toUpperCase(),
                  })
                }
              />
            </label>
            <label>
              Nivel
              <select
                value={next.ubicacion ?? ''}
                onChange={ev =>
                  change({ ...next, ubicacion: ev.target.value })
                }>
                <option value="">Sin ubicación</option>
                {next.ubicacion &&
                  !UBICACION_OPTIONS.some(o => o.value === next.ubicacion) && (
                    <option>{next.ubicacion}</option>
                  )}
                {UBICACION_OPTIONS.map(o => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Zona o ambiente
              <input
                maxLength={200}
                value={next.detalle_ubicacion ?? ''}
                onChange={ev =>
                  change({ ...next, detalle_ubicacion: ev.target.value })
                }
              />
            </label>
          </div>

          <div className={s.editFields}>
            <h3>Ficha técnica</h3>
            <EditAssetFields
              original={detail(asset)}
              type={typeOf(asset)}
              onChange={d => change({ ...next, equipment_detail: d })}
            />
          </div>
          {modified.length > 0 && (
            <div className={s.compare}>
              <h3>Cambios</h3>
              {modified.map(key => (
                <div key={key}>
                  <span>{key}</span>
                  <span>{before[key] || '—'}</span>
                  <ArrowRight size={14} />
                  <b>{after[key] || '—'}</b>
                </div>
              ))}
            </div>
          )}
        </fieldset>
        <div className={s.footer}>
          {problem ? (
            <p role="alert" className={s.failure}>
              {problem}
            </p>
          ) : (
            asset.codigo !== next.codigo && (
              <small>
                Al cambiar el código deberás volver a imprimir el QR.
              </small>
            )
          )}
          <button
            type="button"
            disabled={saving}
            className={s.cancel}
            onClick={close}>
            Cancelar
          </button>
          <button className={s.primary} disabled={!dirty || saving}>
            {saving ? 'Guardando…' : 'Guardar cambios'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
