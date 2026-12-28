import { useState, useEffect, useRef, useMemo } from 'react';
import {
  X,
  ArrowRight,
  ChevronLeft,
  Upload,
  FileText,
  ImageIcon,
  CalendarDays,
  ChevronDown,
} from 'lucide-react';
import type { Asset, EventRow } from './types';
import { Replacement } from './replacement';
import s from './retirement.module.css';

const nice = (v: string) =>
  v.toLocaleLowerCase('es').replace(/\b\w/g, c => c.toUpperCase());
const lima = () =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Lima' }).format(
    new Date(),
  );
const count = (v: number, single: string, multiple: string) =>
  v.toLocaleString('es-PE') + ' ' + (v === 1 ? single : multiple);
export function Retirement({
  immediateOnly = false,
  inventory,
  selected,
  state,
  actor,
  cancel,
  apply,
}: {
  immediateOnly?: boolean;
  inventory: Asset[];
  selected: Asset[];
  state: string;
  actor: string;
  cancel: () => void;
  apply: (
    ids: Set<string>,
    event: EventRow,
    replacements: Record<string, Asset>,
    receipt?: File,
  ) => Promise<void>;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [saving, save] = useState(false);
  const [invalidFile, setInvalidFile] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  function receive(file?: File) {
    if (!file) return;
    if (
      !['image/png', 'image/jpeg', 'image/webp', 'application/pdf'].includes(
        file.type,
      ) ||
      !/[.](pdf|jpe?g|png|webp)$/i.test(file.name) ||
      file.name.length > 255 ||
      !file.size ||
      file.size > 5242880
    ) {
      setInvalidFile('Elige un JPG, PNG, WebP o PDF de hasta 5 MB.');
      return;
    }
    setInvalidFile('');
    attach(file);
  }
  const [review, step] = useState(false),
    [reason, choose] = useState(''),
    [note, write] = useState(''),
    [future, plan] = useState(false),
    [date, setDate] = useState(''),
    [receipt, attach] = useState<File>(),
    [target, edit] = useState<Asset>(),
    [choices, link] = useState<Record<string, Asset>>({}),
    [max, expand] = useState(4),
    [cancelMaintenance, stop] = useState(false),
    [ack, accept] = useState(false),
    [limit, more] = useState(8),
    [error, warn] = useState('');
  const retiring = state === 'Vigentes',
    restoring = state === 'Bajas',
    single = selected.length === 1,
    first = selected[0];
  const heading = retiring
    ? 'Dar de baja'
    : restoring
      ? 'Reactivar'
      : 'Cancelar programación';
  const reasons = retiring
    ? [
        'Fin de vida útil',
        'Reemplazo',
        'Daño irreparable',
        'Retiro definitivo',
        'Registro duplicado',
        'Otro',
      ]
    : restoring
      ? ['Retorno al servicio', 'Corrección de registro', 'Otro']
      : ['Cambio de fecha', 'Se mantiene en uso', 'Otro'];
  const { parents, children, all, locations, blocked, pending, extra } =
    useMemo(() => {
      const ids = new Set(selected.map(a => a.id));
      const parentIds = new Set(selected.map(a => a.parentId));
      const roots = new Map(selected.map(a => [a.id, a]));
      const children = inventory.filter(a => {
        const parent = a.parentId && roots.get(a.parentId);
        if (!parent) return false;
        return retiring
          ? a.state === 'Vigentes'
          : a.state === state &&
              !!parent.events?.[0]?.group &&
              a.events?.[0]?.group === parent.events[0].group;
      });
      const childIds = new Set(children.map(a => a.id));
      const parents = selected.filter(a => !childIds.has(a.id));
      const all = [...parents, ...children];
      const blocked = inventory.find(a =>
        retiring
          ? a.parentId && ids.has(a.parentId) && a.state === 'Programadas'
          : a.state === 'Bajas' && !ids.has(a.id) && parentIds.has(a.id),
      );
      const locations = new Set(parents.map(a => a.site)).size;
      return {
        parents,
        children,
        all,
        locations,
        blocked,
        pending: all.reduce((total, a) => total + a.pending, 0),
        extra: all.reduce((total, a) => total + a.extra, 0),
      };
    }, [inventory, selected, retiring, state]);
  const today = lima();

  const when = future ? date.split('-').reverse().join('/') : 'Hoy';

  const ask =
    !immediateOnly &&
    retiring &&
    !!reason &&
    !['Registro duplicado', 'Otro'].includes(reason);
  const valid =
    !invalidFile &&
    !!reason &&
    !target &&
    (reason !== 'Otro' || !!note.trim()) &&
    (!future || date > today) &&
    (!cancelMaintenance || !!note.trim()) &&
    !blocked;
  const title = single
    ? first.code
    : count(parents.length, 'activo', 'activos');
  useEffect(() => {
    const d = modal.current!;
    d.showModal();
    return () => d.close();
  }, []);
  function changeStep(value: boolean) {
    warn('');
    step(value);
    accept(false);
    more(8);
    body.current?.scrollTo(0, 0);
  }
  async function submit() {
    if (saving) return;
    warn('');
    if (!valid) return;
    if (!review) {
      changeStep(true);
      return;
    }
    if (children.length && !ack) return;
    if (future && date <= lima()) {
      warn('Elige una fecha posterior a hoy.');
      return;
    }
    const group = crypto.randomUUID();
    save(true);
    try {
      await apply(
        new Set(all.map(a => a.id)),
        {
          action: retiring
            ? future
              ? 'Baja programada'
              : 'Baja'
            : restoring
              ? 'Reactivación'
              : 'Cancelación',
          date: future ? date : lima(),
          reason,
          actor,
          group,
          note: note.trim(),
          evidence: receipt?.name,
          cancelMaintenance,
          timestamp: new Date().toLocaleString('es-PE', {
            timeZone: 'America/Lima',
          }),
        },
        ask ? choices : {},
        receipt,
      );
    } catch (e) {
      warn(e instanceof Error ? e.message : 'No se pudo guardar.');
      body.current?.scrollTo(0, body.current.scrollHeight);
    } finally {
      save(false);
    }
  }

  const work = all.filter(a => a.pending > 0);
  const list = (
    <div className={s.items}>
      {parents.slice(0, limit).map(a => (
        <div key={a.id}>
          <b>{a.code}</b>
          <span>{nice(a.site)}</span>
        </div>
      ))}
      {parents.length > limit && (
        <button type="button" onClick={() => more(limit + 30)}>
          Ver más activos
        </button>
      )}
    </div>
  );
  return (
    <dialog
      ref={modal}
      className={s.panel}
      data-review={review}
      aria-labelledby="retireTitle"
      onCancel={e => {
        e.preventDefault();
        if (!saving) cancel();
      }}>
      <form
        onSubmit={e => {
          e.preventDefault();
          submit();
        }}>
        <header>
          <div>
            <small>
              {target
                ? 'Reemplazo'
                : review
                  ? '02  /  Confirmación'
                  : '01  /  Datos del movimiento'}
            </small>
            <h2 id="retireTitle">
              {target
                ? 'Activo de reemplazo'
                : review
                  ? retiring
                    ? 'Revisar baja'
                    : restoring
                      ? 'Revisar reactivación'
                      : 'Revisar cancelación'
                  : heading}
            </h2>
          </div>
          <button
            type="button"
            aria-label="Cerrar"
            disabled={saving}
            onClick={cancel}>
            <X size={19} />
          </button>
        </header>
        <div ref={body} className={s.content}>
          {target ? (
            <Replacement
              target={target}
              choices={choices}
              exclude={all}
              back={() => edit(undefined)}
              done={a => {
                const next = { ...choices };
                if (a) next[target.id] = a;
                else delete next[target.id];
                link(next);
                edit(undefined);
              }}
            />
          ) : (
            <>
              <section className={s.scope}>
                <div>
                  <strong>{title}</strong>
                  <span>
                    {single
                      ? [first.type, nice(first.site)]
                          .filter(Boolean)
                          .join(' · ')
                      : count(locations, 'inmueble', 'inmuebles')}
                  </span>
                  {single && <span>{first.loc || 'Sin ubicación'}</span>}
                </div>
                {!single && (
                  <details open={review}>
                    <summary>
                      {review ? 'Activos incluidos' : 'Ver selección'}{' '}
                      <ChevronDown size={15} />
                    </summary>
                    {list}
                  </details>
                )}
              </section>
              {blocked && (
                <p className={s.warning}>
                  {retiring
                    ? 'Cancela primero la baja programada de '
                    : 'Reactiva primero el activo principal '}
                  {blocked.code}.
                </p>
              )}
              {!review ? (
                <div className={s.fields} key="edit">
                  <fieldset>
                    <legend>
                      {retiring ? 'Motivo de baja' : 'Motivo'}
                      {!single ? ' para todo el grupo' : ''}
                    </legend>
                    <div className={s.choices}>
                      {reasons.map(r => (
                        <button
                          type="button"
                          key={r}
                          aria-pressed={reason === r}
                          onClick={() => choose(r)}>
                          {r}
                        </button>
                      ))}
                    </div>
                  </fieldset>
                  {!immediateOnly && retiring && (
                    <fieldset>
                      <legend>Fecha de baja</legend>
                      <div className={s.time}>
                        <button
                          type="button"
                          aria-pressed={!future}
                          onClick={() => plan(false)}>
                          Hoy
                        </button>
                        <button
                          type="button"
                          aria-pressed={future}
                          onClick={() => plan(true)}>
                          <CalendarDays size={15} />
                          Programar
                        </button>
                        {future && (
                          <input
                            aria-label="Fecha de baja"
                            type="date"
                            value={date}
                            min={new Date(Date.parse(today) + 86400000)
                              .toISOString()
                              .slice(0, 10)}
                            onChange={e => setDate(e.target.value)}
                          />
                        )}
                      </div>
                      {future && date && date <= today && (
                        <p className={s.warning}>
                          Selecciona una fecha posterior a hoy.
                        </p>
                      )}
                    </fieldset>
                  )}
                  {ask && (
                    <fieldset>
                      <legend>
                        {single
                          ? '¿Qué activo lo reemplazará?'
                          : 'Reemplazos por activo'}{' '}
                        <small>Opcional</small>
                      </legend>
                      <div className={s.links}>
                        {parents.slice(0, max).map(a => (
                          <button
                            type="button"
                            key={a.id}
                            onClick={() => {
                              edit(a);
                              body.current?.scrollTo(0, 0);
                            }}>
                            {!single && <b>{a.code}</b>}
                            <span>
                              {choices[a.id]?.code || 'Elegir o crear activo'}
                            </span>
                            <ArrowRight size={15} />
                          </button>
                        ))}
                        {max < parents.length && (
                          <button
                            type="button"
                            onClick={() => expand(max + 20)}>
                            Ver más activos
                          </button>
                        )}
                      </div>
                    </fieldset>
                  )}
                  {!immediateOnly && retiring && pending > 0 && (
                    <label className={s.ack}>
                      <input
                        type="checkbox"
                        checked={cancelMaintenance}
                        onChange={e => stop(e.target.checked)}
                      />
                      Cancelar{' '}
                      {count(
                        pending,
                        'mantenimiento pendiente',
                        'mantenimientos pendientes',
                      )}{' '}
                      al dar de baja
                    </label>
                  )}
                  <label>
                    {cancelMaintenance
                      ? 'Justificación de la cancelación'
                      : 'Observaciones'}{' '}
                    {reason !== 'Otro' && !cancelMaintenance && (
                      <small>Opcional</small>
                    )}
                    <textarea
                      rows={2}
                      value={note}
                      onChange={e => write(e.target.value)}
                      maxLength={1000}
                    />
                  </label>
                  <div>
                    <div
                      className={s.attachment}
                      data-selected={!!receipt}
                      onDragOver={e => e.preventDefault()}
                      onDrop={e => {
                        e.preventDefault();
                        receive(e.dataTransfer.files[0]);
                      }}>
                      <input
                        hidden
                        type="file"
                        aria-label="Evidencia"
                        ref={fileRef}
                        accept="image/png,image/jpeg,image/webp,application/pdf"
                        onChange={e => {
                          receive(e.target.files?.[0]);
                          e.target.value = '';
                        }}
                      />
                      {receipt ? (
                        receipt.type === 'application/pdf' ? (
                          <FileText size={21} />
                        ) : (
                          <ImageIcon size={21} />
                        )
                      ) : (
                        <Upload size={19} />
                      )}
                      <div>
                        <b title={receipt?.name}>
                          {receipt?.name || 'Evidencia opcional'}
                        </b>
                        <small>
                          {receipt
                            ? receipt.name.split('.').pop()?.toUpperCase() +
                              ' · ' +
                              (receipt.size >= 1048576
                                ? (receipt.size / 1048576).toFixed(1) + ' MB'
                                : Math.max(1, Math.ceil(receipt.size / 1024)) +
                                  ' KB')
                            : 'Imagen o PDF de hasta 5 MB'}
                        </small>
                      </div>
                      <button
                        type="button"
                        onClick={() => fileRef.current?.click()}>
                        {receipt ? 'Cambiar' : 'Agregar archivo'}
                      </button>
                      {receipt && (
                        <button
                          type="button"
                          aria-label="Quitar evidencia"
                          onClick={() => {
                            attach(undefined);
                            setInvalidFile('');
                          }}>
                          <X size={16} />
                        </button>
                      )}
                    </div>
                    {invalidFile && (
                      <p role="alert">
                        {invalidFile}
                        <button
                          type="button"
                          onClick={() => setInvalidFile('')}>
                          Descartar
                        </button>
                      </p>
                    )}
                  </div>
                </div>
              ) : (
                <div key="review" className={s.fields}>
                  <dl>
                    <dt>Motivo</dt>
                    <dd>{reason}</dd>
                    <dt>{retiring ? 'Fecha de baja' : 'Fecha'}</dt>
                    <dd>{when}</dd>
                    <dt>Responsable</dt>
                    <dd>{actor}</dd>
                    {ask && (
                      <>
                        <dt>Reemplazo</dt>
                        <dd>
                          {Object.keys(choices).length
                            ? parents
                                .filter(a => choices[a.id])
                                .map(a => (
                                  <div key={a.id}>
                                    {!single && a.code + ' → '}
                                    {choices[a.id].code}
                                    {choices[a.id].id.startsWith('new:')
                                      ? ' (nuevo)'
                                      : ''}
                                  </div>
                                ))
                            : 'Sin reemplazo'}
                        </dd>
                      </>
                    )}
                    {note && (
                      <>
                        <dt>Observaciones</dt>
                        <dd>{note}</dd>
                      </>
                    )}
                    {receipt && (
                      <>
                        <dt>Evidencia</dt>
                        <dd>{receipt.name}</dd>
                      </>
                    )}
                  </dl>
                  {retiring && (
                    <div className={s.impact}>
                      {future &&
                        ask &&
                        Object.values(choices).some(r =>
                          r.id.startsWith('new:'),
                        ) && (
                          <p>
                            El reemplazo nuevo se crea hoy y permanece vigente
                            si cancelas la programación.
                          </p>
                        )}
                      <b>{future ? 'Desde el ' + when : 'Desde hoy'}</b>
                      <p>
                        {all.length === 1
                          ? 'El activo dejará'
                          : 'Los activos dejarán'}{' '}
                        de participar en nuevos checklists y en la operatividad.
                        Se conservan el QR y el historial.
                      </p>
                      {pending > 0 && (
                        <p>
                          {cancelMaintenance
                            ? 'Por cancelar'
                            : pending === 1
                              ? 'Se mantiene'
                              : 'Se mantienen'}{' '}
                          · {count(pending, 'mantenimiento', 'mantenimientos')}{' '}
                          (
                          {work
                            .slice(0, 4)
                            .map(a => a.code)
                            .join(', ')}
                          {work.length > 4 ? '…' : ''})
                        </p>
                      )}
                      {extra > 0 && (
                        <p>
                          Inspecciones extraordinarias por cancelar · {extra}
                        </p>
                      )}
                    </div>
                  )}
                  {children.length > 0 && (
                    <div>
                      <label className={s.ack}>
                        <input
                          type="checkbox"
                          checked={ack}
                          onChange={e => accept(e.target.checked)}
                        />
                        Confirmo que se incluyen{' '}
                        {count(
                          children.length,
                          'subcomponente',
                          'subcomponentes',
                        )}{' '}
                      </label>
                      <p className={s.codes}>
                        {children.map(a => (
                          <span key={a.id}>
                            {a.type.split(' · ').at(-1)} · {a.code}
                          </span>
                        ))}
                      </p>
                    </div>
                  )}
                </div>
              )}
              {error && <p role="alert">{error}</p>}
            </>
          )}
        </div>
        {!target && (
          <footer>
            <button
              type="button"
              disabled={saving}
              onClick={() => (review ? changeStep(false) : cancel())}>
              {review && <ChevronLeft size={15} />}
              {review ? 'Volver' : 'Cancelar'}
            </button>
            <button
              type="submit"
              disabled={
                saving || !valid || (review && !!children.length && !ack)
              }>
              {saving
                ? 'Guardando…'
                : review
                  ? future
                    ? 'Programar baja'
                    : retiring
                      ? 'Confirmar baja'
                      : restoring
                        ? 'Reactivar'
                        : 'Confirmar cancelación'
                  : 'Revisar'}
              {!review && <ArrowRight size={16} />}
            </button>
          </footer>
        )}
      </form>
    </dialog>
  );
}
