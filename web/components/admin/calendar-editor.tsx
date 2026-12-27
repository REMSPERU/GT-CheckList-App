'use client';

import { useState } from 'react';
import { Check, Search, X } from 'lucide-react';
import { getSupabaseClient } from '@/lib/supabase-browser';
import { validDay } from '@/lib/checklist-period';
import {
  saveCalendarDay,
  upsertAdminChecklistWorkdayConfig,
  type getAdminChecklistWorkdayCalendar,
} from '@/services/admin/checklist.service';
import { DateField } from './schedule-rule-fields';
import s from './global-calendar.module.css';

type Mode = 'days' | 'general' | 'sites';
type Kind = 'off' | 'working' | 'holiday' | 'inherit';
type Calendar = Awaited<ReturnType<typeof getAdminChecklistWorkdayCalendar>>;
const normalize = (v: string) =>
  v
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
const week = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const choices = [
  ['off', 'No laborable'],
  ['working', 'Laborable'],
  ['holiday', 'Feriado'],
] as const;
const kindOf = (e: Calendar['exceptions'][number]) =>
  e.is_working_day ? 'working' : e.kind === 'custom' ? 'off' : 'holiday';

interface Props {
  mode: Mode;
  ids: string[];
  day: string;
  sites: { key: string; name: string }[];
  calendar: Calendar;
  onClose: () => void;
  saved: (day: string, message: string) => void;
}
export function CalendarEditor({
  mode,
  ids,
  day,
  sites,
  calendar,
  onClose,
  saved,
}: Props) {
  const [scope, setScope] = useState(mode);
  const [selected, setSelected] = useState(ids);
  const [work, setWork] = useState(calendar.config.work_days);
  const [date, setDate] = useState(day);
  const [input, setInput] = useState<Kind | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [review, confirm] = useState(false);
  const weekly = scope === 'days',
    group = scope === 'sites';
  const dates = calendar.exceptions.filter(e => e.exception_date === date);
  const base = dates.find(e => !e.property_id);
  const existing = group
    ? dates.filter(e => e.property_id && selected.includes(e.property_id))
    : base
      ? [base]
      : [];
  const common =
    existing[0] &&
    existing.every(
      e =>
        e.description === existing[0].description &&
        kindOf(e) === kindOf(existing[0]),
    )
      ? existing[0]
      : null;
  const mixed = existing.length > 0 && !common;
  const closed = base
    ? !base.is_working_day
    : !work.includes(new Date(date).getUTCDay() || 7);
  const kind =
    input ??
    (common && common.kind !== 'national'
      ? kindOf(common)
      : closed
        ? 'working'
        : 'off');
  const reason =
    text ?? (common?.kind === 'national' ? '' : (common?.description ?? ''));
  const selectedSites = sites.filter(t => selected.includes(t.key));
  const filtered = sites.filter(t =>
    normalize(t.name).includes(normalize(query)),
  );
  const all =
    filtered.length > 0 && filtered.every(t => selected.includes(t.key));
  const disabled = weekly
    ? !work.length
    : !validDay(date) ||
      (group && !selected.length) ||
      (kind === 'holiday' && !reason.trim()) ||
      (mixed && !input) ||
      (kind === 'inherit' && !existing.length);
  const inherit = kind === 'inherit';
  const target = group
    ? selected.length === 1
      ? selectedSites[0]?.name
      : selected.length + ' inmuebles'
    : 'Todos los inmuebles';
  const reset = () => {
    setInput(null);
    setText(null);
    setError('');
  };
  function pick(list: string[]) {
    setSelected(list);
    if (
      input === 'inherit' &&
      !dates.some(e => e.property_id && list.includes(e.property_id))
    )
      setInput(null);
  }
  async function submit() {
    if (busy || disabled) return;
    if (
      !weekly &&
      !review &&
      (!group || selected.length > 1 || inherit || existing.length > 0)
    ) {
      confirm(true);
      return;
    }
    setBusy(true);
    setError('');
    try {
      const db = getSupabaseClient();
      if (weekly) await upsertAdminChecklistWorkdayConfig(db, [...work].sort());
      else
        await saveCalendarDay(
          db,
          date,
          group ? selected : null,
          kind,
          reason,
          calendar.exceptions,
        );
      saved(
        date,
        weekly
          ? 'Semana general actualizada'
          : (inherit ? 'Excepción retirada' : 'Calendario actualizado') +
              ' · ' +
              target,
      );
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'No se pudo guardar el calendario.',
      );
      setBusy(false);
    }
  }
  return (
    <dialog
      className={s.dialog}
      aria-labelledby="calendar-editor-title"
      ref={el => {
        if (el && !el.open) el.showModal();
      }}
      onCancel={e => {
        e.preventDefault();
        if (!busy) onClose();
      }}>
      <form
        onSubmit={e => {
          e.preventDefault();
          void submit();
        }}>
        <header>
          <h2 id="calendar-editor-title">
            {weekly
              ? 'Semana general'
              : review
                ? 'Revisar cambios'
                : 'Excepción de calendario'}
          </h2>
          <button
            type="button"
            aria-label="Cerrar"
            disabled={busy}
            onClick={onClose}>
            <X size={18} />
          </button>
        </header>
        <div className={s.body} inert={busy}>
          {weekly ? (
            <div className={s.weekBox}>
              <h3>Días laborables</h3>
              {week.map((w, i) => (
                <button
                  key={w}
                  type="button"
                  disabled={busy}
                  aria-pressed={work.includes(i + 1)}
                  onClick={() =>
                    setWork(
                      work.includes(i + 1)
                        ? work.filter(n => n !== i + 1)
                        : [...work, i + 1],
                    )
                  }>
                  {w}
                </button>
              ))}
              <p>Las programaciones con días propios se mantienen.</p>
            </div>
          ) : review ? (
            <section className={s.reviewBox}>
              <b>
                {date.split('-').reverse().join('/')} ·{' '}
                {inherit
                  ? group
                    ? 'Volver al calendario general'
                    : 'Quitar excepción'
                  : choices.find(([k]) => k === kind)?.[1]}
              </b>
              {!inherit && reason.trim() && <p>{reason}</p>}
              <h3>{target}</h3>
              {group && selected.length > 1 && (
                <ul>
                  {selectedSites.map(t => (
                    <li key={t.key}>{t.name}</li>
                  ))}
                </ul>
              )}
              {group && existing.length > 0 && !inherit && (
                <p>
                  Se reemplazará la excepción de {existing.length}{' '}
                  {existing.length === 1 ? 'inmueble' : 'inmuebles'}.
                </p>
              )}
              {!group && <p>Se conservan las excepciones de cada inmueble.</p>}
            </section>
          ) : (
            <>
              <div className={s.dateBlock}>
                <DateField
                  label="Fecha"
                  min="2000-01-01"
                  allowClear={false}
                  value={date}
                  onChange={v => {
                    setDate(v);
                    reset();
                  }}
                />
                <div>
                  <small>Calendario general</small>
                  <strong>
                    {base?.description ||
                      (closed ? 'No laborable' : 'Laborable')}
                  </strong>
                  {base && (
                    <small>
                      {base.kind === 'national'
                        ? 'Feriado nacional'
                        : base.is_working_day
                          ? 'Laborable'
                          : 'No laborable'}
                    </small>
                  )}
                </div>
              </div>
              <div className={s.views} role="group" aria-label="Aplicar a">
                <button
                  type="button"
                  aria-pressed={!group}
                  onClick={() => {
                    setScope('general');
                    reset();
                  }}>
                  Todos los inmuebles
                </button>
                <button
                  type="button"
                  aria-pressed={group}
                  onClick={() => {
                    setScope('sites');
                    reset();
                  }}>
                  Elegir inmuebles
                </button>
              </div>
              {group && (
                <div className={s.chooser}>
                  <div>
                    <Search size={15} />
                    <input
                      type="search"
                      aria-label="Buscar inmueble"
                      value={query}
                      autoComplete="off"
                      placeholder="Buscar inmueble"
                      onChange={e => setQuery(e.target.value)}
                      onKeyDown={e => {
                        if (e.key === 'Enter') e.preventDefault();
                      }}
                    />
                    <button
                      type="button"
                      disabled={!filtered.length}
                      onClick={() =>
                        pick(
                          all
                            ? selected.filter(
                                id => !filtered.some(t => t.key === id),
                              )
                            : Array.from(
                                new Set([
                                  ...selected,
                                  ...filtered.map(t => t.key),
                                ]),
                              ),
                        )
                      }>
                      {all ? 'Desmarcar' : 'Marcar'} {filtered.length}
                    </button>
                  </div>
                  {selectedSites.length > 0 && (
                    <aside>
                      {selectedSites.map(t => (
                        <button
                          type="button"
                          key={t.key}
                          aria-label={'Quitar ' + t.name}
                          onClick={() =>
                            pick(selected.filter(id => id !== t.key))
                          }>
                          {t.name}
                          <X size={12} />
                        </button>
                      ))}
                    </aside>
                  )}
                  <section aria-label="Inmuebles">
                    {filtered.length === 0 && <p>Sin coincidencias</p>}
                    {filtered.map(t => {
                      const custom = dates.find(e => e.property_id === t.key);
                      return (
                        <button
                          type="button"
                          key={t.key}
                          aria-pressed={selected.includes(t.key)}
                          onClick={() =>
                            pick(
                              selected.includes(t.key)
                                ? selected.filter(id => id !== t.key)
                                : [...selected, t.key],
                            )
                          }>
                          <span>
                            <Check size={12} />
                          </span>
                          {t.name}
                          {custom && (
                            <small>
                              {custom.is_working_day
                                ? 'Laborable'
                                : custom.kind === 'holiday'
                                  ? 'Feriado'
                                  : 'No laborable'}
                            </small>
                          )}
                        </button>
                      );
                    })}
                  </section>
                </div>
              )}
              <div className={s.kinds} role="group" aria-label="Tipo de día">
                {choices.map(([value, name]) => (
                  <button
                    type="button"
                    key={value}
                    aria-pressed={(!mixed || !!input) && kind === value}
                    onClick={() => setInput(value)}>
                    {name}
                  </button>
                ))}
              </div>
              {mixed && !input && (
                <p>Hay excepciones distintas. Elige cómo quedará la fecha.</p>
              )}
              {!inherit && (
                <label>
                  {kind === 'holiday'
                    ? 'Nombre del feriado'
                    : 'Motivo (opcional)'}
                  <input
                    value={reason}
                    maxLength={255}
                    required={kind === 'holiday'}
                    placeholder={
                      kind === 'holiday'
                        ? 'Ej. Aniversario regional'
                        : 'Ej. Atención especial'
                    }
                    onChange={e => setText(e.target.value)}
                  />
                </label>
              )}
              {existing.length > 0 && common?.kind !== 'national' && (
                <button
                  type="button"
                  className={s.restore}
                  aria-pressed={inherit}
                  onClick={() => setInput(inherit ? null : 'inherit')}>
                  {group
                    ? 'Volver al calendario general'
                    : 'Quitar excepción general'}
                  {inherit && <Check size={15} />}
                </button>
              )}
            </>
          )}
          {error && <p role="alert">{error}</p>}
        </div>
        <footer>
          <button
            type="button"
            disabled={busy}
            onClick={() => (review ? confirm(false) : onClose())}>
            {review ? 'Volver' : 'Cancelar'}
          </button>
          <button className={s.primary} disabled={busy || disabled}>
            {busy
              ? 'Guardando…'
              : review || weekly
                ? 'Guardar cambios'
                : group && selected.length > 0
                  ? (selected.length === 1 && !existing.length
                      ? 'Guardar'
                      : 'Revisar') +
                    ' · ' +
                    selected.length +
                    (selected.length === 1 ? ' inmueble' : ' inmuebles')
                  : 'Revisar cambios'}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
