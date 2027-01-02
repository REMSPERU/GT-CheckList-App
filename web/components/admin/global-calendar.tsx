'use client';

import { LoadingPanel } from '@/components/ui/request-status';
import { useState } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Pencil,
  Plus,
} from 'lucide-react';
import { shiftDay, validDay } from '@/lib/checklist-period';
import { scheduleWindow } from '@/lib/checklist-schedule-day';
import { getSupabaseClient } from '@/lib/supabase-browser';
import { useChecklistReport, useLimaDay } from '@/hooks/use-checklist-report';
import { listAdminProperties } from '@/services/admin/properties.service';
import { listAdminEquipmentTypes } from '@/services/admin/equipment-types.service';
import {
  getAdminChecklistWorkdayCalendar,
  listAdminChecklistSchedules,
} from '@/services/admin/checklist.service';
import type {
  AdminChecklistScheduleRow as Rule,
  AdminChecklistWorkdayExceptionRow as Exception,
} from '@/types/admin';
import { FilterPicker } from './operation-subcategory-picker';
import { frequency } from './checklist-review';
import s from './global-calendar.module.css';
import { CalendarEditor } from './calendar-editor';

const week = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const weekday = (day: string) => new Date(day).getUTCDay() || 7;
const days = (start: string, length: number) =>
  Array.from({ length }, (_, i) => shiftDay(start, i));
const count = (n: number, singular: string, plural = singular + 's') =>
  n + ' ' + (n === 1 ? singular : plural);
const label = (n: number) =>
  n === 1 ? '1 programación' : n + ' programaciones';
const title = (v: string) =>
  v.slice(0, 1).toLocaleUpperCase('es') + v.slice(1).toLocaleLowerCase('es');
function date(day: string, options: Intl.DateTimeFormatOptions) {
  return title(
    new Date(day).toLocaleDateString('es-PE', { ...options, timeZone: 'UTC' }),
  );
}
const longDay = (d: string) =>
  date(d, { weekday: 'long', day: 'numeric', month: 'long' });
function jump(day: string, months: number) {
  const d = new Date(day);
  const n = d.getUTCDate();
  d.setUTCMonth(d.getUTCMonth() + months + 1, 0);
  d.setUTCDate(Math.min(n, d.getUTCDate()));
  return d.toISOString().slice(0, 10);
}
async function loadRules() {
  const db = getSupabaseClient();
  const [properties, types, calendar] = await Promise.all([
    listAdminProperties(db),
    listAdminEquipmentTypes(db),
    getAdminChecklistWorkdayCalendar(db),
  ]);
  const schedules = await listAdminChecklistSchedules(db, properties, types);
  const sites = properties.map(p => ({ key: p.id, name: p.name }));
  const rules = schedules
    .filter(r => r.is_active)
    .sort((a, b) => a.equipmentName.localeCompare(b.equipmentName, 'es'));
  return { rules, sites, calendar };
}
export default function GlobalCalendar() {
  const { state, refresh } = useChecklistReport(loadRules, false);
  if (state?.error)
    return (
      <p role="alert">
        No se pudo cargar el calendario.{' '}
        <button onClick={refresh}>Reintentar</button>
      </p>
    );
  if (!state?.report) return <LoadingPanel>Cargando calendario…</LoadingPanel>;
  return <Planner {...state.report} refresh={refresh} />;
}
function Planner({
  rules,
  sites,
  calendar,
  refresh,
}: Awaited<ReturnType<typeof loadRules>> & { refresh: () => void }) {
  const params = useSearchParams();
  const today = useLimaDay();
  const requested = params.get('fecha') || '';
  const [day, setDay] = useState(validDay(requested) ? requested : today);
  const [site, setSite] = useState('');
  const [openSite, setOpenSite] = useState('');

  const [editor, edit] = useState<null | {
    mode: 'days' | 'general' | 'sites';
    ids: string[];
  }>(null);
  const [notice, setNotice] = useState('');
  const work = calendar.config.work_days;
  const exceptions = calendar.exceptions;
  const scope = site ? rules.filter(r => r.property_id === site) : rules;
  const byDate = new Map<string, Exception[]>();
  for (const e of exceptions) {
    if (
      e.property_id &&
      (site
        ? e.property_id !== site
        : !sites.some(t => t.key === e.property_id))
    )
      continue;
    const list = byDate.get(e.exception_date) ?? [];
    list.push(e);
    byDate.set(e.exception_date, list);
  }
  function special(d: string, id = site) {
    const all = byDate.get(d);
    return (
      all?.find(e => e.property_id === id) ??
      all?.find(e => !e.property_id) ??
      (!id ? all?.[0] : undefined)
    );
  }
  const baseline = { ...calendar, exceptions: [] };
  const cache = new Map<string, Rule[]>();
  const active = (d: string) => {
    const cached = cache.get(d);
    if (cached) return cached;
    const enabled = scope.filter(r => scheduleWindow(r, d, calendar));
    cache.set(d, enabled);
    return enabled;
  };
  function compare(d: string) {
    const available = new Set(active(d));
    return scope.filter(
      rule => available.has(rule) !== !!scheduleWindow(rule, d, baseline),
    );
  }
  const first = day.slice(0, 8) + '01';
  const last = shiftDay(jump(first, 1), -1);
  const month = days(
    shiftDay(first, 1 - weekday(first)),
    Math.ceil((weekday(first) - 1 + Number(last.slice(-2))) / 7) * 7,
  );
  const dates = days(shiftDay(day, 1 - weekday(day)), 7);
  const year = day.slice(0, 4);
  const annual = Array.from(byDate.keys(), d => special(d)!)
    .filter(e => e.exception_date.startsWith(year))
    .sort((a, b) => b.exception_date.localeCompare(a.exception_date));
  const inMonth = (e: Exception) =>
    e.exception_date >= first && e.exception_date <= last;
  const current = annual.filter(inMonth).reverse();
  const others = annual.filter(e => !inMonth(e));
  const selected = special(day);
  const todayRules = active(day);
  const changed = selected ? compare(day) : [];
  const specific = (d: string) =>
    (byDate.get(d) ?? []).filter(e => e.property_id);
  const local = specific(day);
  const visible = sites.filter(t =>
    site
      ? t.key === site
      : rules.some(r => r.property_id === t.key) ||
        local.some(e => e.property_id === t.key),
  );
  const national = byDate.get(day)?.find(e => e.kind === 'national');
  const enabled = changed.filter(r => todayRules.includes(r)).length;
  const suspended = changed.length - enabled;
  const totals = new Set(todayRules.map(r => r.property_id)).size;
  const inherited = todayRules.filter(r => !r.work_days).length;
  const matrix = dates.map(d => {
    const row = new Map<string, number>();
    for (const rule of active(d))
      row.set(rule.property_id, (row.get(rule.property_id) ?? 0) + 1);
    return row;
  });
  function choose(d: string, expand = site) {
    if (!validDay(d)) return;
    setDay(d);
    setOpenSite(expand);
    edit(null);
    setNotice('');
    const query = new URLSearchParams(location.search);
    query.delete('vista');
    query.set('fecha', d);
    window.history.replaceState(null, '', '?' + query.toString());
  }

  function caption(d: string) {
    const event = special(d);
    if (!event) return '';
    if (!site && event.property_id && specific(d).length > 1)
      return count(specific(d).length, 'inmueble');
    return (
      (event.description &&
      event.description === event.description.toUpperCase()
        ? title(event.description)
        : event.description) ||
      (event.is_working_day
        ? 'Laborable'
        : event.kind === 'holiday'
          ? 'Feriado'
          : 'No laborable')
    );
  }
  function eventLabel(d: string) {
    const event = special(d);
    if (!event) return '';
    if (!site && event.property_id && specific(d).length > 1)
      return 'Excepciones por inmueble';
    if (event.kind === 'national') return 'Feriado nacional';
    return event.kind === 'holiday'
      ? 'Feriado'
      : event.is_working_day
        ? 'Laborable'
        : 'No laborable';
  }
  function manage() {
    const ids = site ? [site] : local.map(e => e.property_id!);
    edit({ mode: ids.length || national ? 'sites' : 'general', ids });
  }
  function exceptionRow(e: Exception) {
    const d = e.exception_date;
    const n = specific(d).length;
    return (
      <button key={d} aria-pressed={d === day} onClick={() => choose(d)}>
        <span>
          <b>{Number(d.slice(-2))}</b>
          {date(d, { month: 'short' }).replace('.', '')}
        </span>
        <strong>
          {caption(d)}
          <small>{eventLabel(d)}</small>
        </strong>
        <em>{n ? count(n, 'inmueble') : 'General'}</em>
        <ChevronRight size={15} />
      </button>
    );
  }
  return (
    <section className={s.root}>
      <div className={s.tools}>
        <button
          className={s.pattern}
          aria-label="Semana general"
          onClick={() => edit({ mode: 'days', ids: [] })}>
          <b>Semana general</b>
          {week.map((w, i) => (
            <span
              key={w}
              data-on={work.includes(i + 1)}
              aria-label={
                w + (work.includes(i + 1) ? ' laborable' : ' no laborable')
              }>
              {w}
            </span>
          ))}
          <Pencil size={14} />
        </button>
        <div className={s.filter}>
          <FilterPicker
            options={sites}
            value={site}
            onChange={v => {
              setSite(v);
              setOpenSite(v);
            }}
            noun="inmueble"
            label="Filtrar programaciones por inmueble"
            allLabel="Todos los inmuebles"
          />
        </div>
        <button
          className={s.primary}
          onClick={() => edit({ mode: 'sites', ids: site ? [site] : [] })}>
          <Plus size={16} />
          Nueva excepción
        </button>
      </div>
      {notice && (
        <div className={s.note} role="status">
          {notice}
          <button onClick={() => setNotice('')}>Cerrar</button>
        </div>
      )}
      <div className={s.layout}>
        <section className={s.monthCard} aria-label="Calendario mensual">
          <div className={s.nav}>
            <button
              aria-label="Mes anterior"
              disabled={!validDay(jump(day, -1))}
              onClick={() => choose(jump(day, -1))}>
              <ChevronLeft size={17} />
            </button>
            <h2>{date(day, { month: 'long', year: 'numeric' })}</h2>
            <button
              aria-label="Mes siguiente"
              onClick={() => choose(jump(day, 1))}>
              <ChevronRight size={17} />
            </button>
            <button className={s.today} onClick={() => choose(today)}>
              Hoy
            </button>
          </div>
          <div className={s.month} key={first}>
            {week.map(w => (
              <b key={w}>{w}</b>
            ))}
            {month.map(d => {
              const event = special(d);
              const n = active(d).length;
              const name = caption(d);
              return (
                <button
                  key={d}
                  onClick={() => choose(d)}
                  aria-label={
                    longDay(d) + ', ' + label(n) + (event ? ', ' + name : '')
                  }
                  title={event ? name : undefined}
                  disabled={!validDay(d)}
                  aria-pressed={day === d}
                  data-out={d < first || d > last}
                  data-special={!!event}
                  data-empty={!n}>
                  <span data-current={d === today}>{Number(d.slice(8))}</span>
                  {event ? (
                    <strong>
                      {name.length > 10
                        ? event.kind === 'national' || event.kind === 'holiday'
                          ? 'Feriado'
                          : event.is_working_day
                            ? 'Laborable'
                            : 'Excepción'
                        : name}
                    </strong>
                  ) : n > 0 ? (
                    <small>{n}</small>
                  ) : null}
                </button>
              );
            })}
          </div>
          <div className={s.legend}>
            <span>Programaciones por día</span>
            <span>Excepción</span>
          </div>
        </section>
        <section className={s.detail} aria-label="Programaciones por inmueble">
          <header>
            <div aria-live="polite" key={day}>
              <h2>{longDay(day)}</h2>
              <span>
                {todayRules.length
                  ? label(todayRules.length) + ' · ' + count(totals, 'inmueble')
                  : 'Sin programaciones habilitadas'}
              </span>
            </div>
            {selected && (
              <button onClick={manage} aria-label="Editar excepción">
                <Pencil size={14} />
                Gestionar
              </button>
            )}
            {selected ? (
              <div className={s.impact}>
                <strong>
                  {caption(day)}
                  <small>
                    {eventLabel(day)}
                    {local.length && !site && !selected.property_id
                      ? ' · ' + count(local.length, 'excepción', 'excepciones')
                      : ''}
                  </small>
                </strong>
                <span>
                  {[
                    suspended ? count(suspended, 'suspendida') : '',
                    enabled ? count(enabled, 'habilitada') : '',
                  ]
                    .filter(Boolean)
                    .join(' · ') || 'Sin cambios'}
                </span>
              </div>
            ) : todayRules.length > 0 ? (
              <div className={s.origin}>
                <span>
                  Semana general <b>{inherited}</b>
                </span>
                <span>
                  Días propios <b>{todayRules.length - inherited}</b>
                </span>
              </div>
            ) : null}
          </header>
          <div className={s.matrix}>
            <div className={s.row}>
              <b>Inmueble</b>
              {dates.map((d, i) => (
                <button
                  key={d}
                  aria-label={longDay(d)}
                  aria-pressed={day === d}
                  disabled={!validDay(d)}
                  data-special={!!special(d)}
                  onClick={() => choose(d, openSite)}>
                  {week[i]}
                  <b>{Number(d.slice(-2))}</b>
                </button>
              ))}
            </div>
            {visible.map(t => {
              const expanded = openSite === t.key;
              const live = todayRules.filter(r => r.property_id === t.key);
              const changes = changed.filter(r => r.property_id === t.key);
              const paused = changes.filter(r => !live.includes(r));
              const details = [...live, ...paused];
              const own = local.find(e => e.property_id === t.key);
              const extra = own?.is_working_day ?? selected?.is_working_day;
              return (
                <div key={t.key}>
                  <div className={s.row}>
                    <button
                      aria-label={t.name}
                      aria-expanded={expanded}
                      onClick={() => setOpenSite(expanded ? '' : t.key)}>
                      <ChevronDown size={14} />
                      <span>
                        {t.name}
                        {own ? (
                          <small>
                            {own.kind === 'holiday'
                              ? 'Feriado'
                              : own.is_working_day
                                ? 'Laborable'
                                : 'No laborable'}{' '}
                            · Propio
                          </small>
                        ) : changes.length > 0 ? (
                          <small>
                            {count(
                              changes.length,
                              extra ? 'habilitada' : 'suspendida',
                            )}
                          </small>
                        ) : null}
                      </span>
                    </button>
                    {dates.map((d, i) => {
                      const n = matrix[i].get(t.key) || 0;
                      return (
                        <button
                          key={d}
                          aria-label={
                            t.name + ', ' + longDay(d) + ', ' + label(n)
                          }
                          aria-pressed={d === day}
                          data-filled={!!n}
                          data-special={!!special(d, t.key)}
                          disabled={!validDay(d)}
                          onClick={() => choose(d, t.key)}>
                          {n || '–'}
                        </button>
                      );
                    })}
                  </div>
                  {expanded && (
                    <div className={s.rules}>
                      <button
                        className={s.perSite}
                        onClick={() => edit({ mode: 'sites', ids: [t.key] })}>
                        <Pencil size={13} />
                        {own?.description ||
                          (own ? 'Editar excepción' : 'Personalizar este día')}
                      </button>
                      {!details.length && (
                        <p>
                          Sin programaciones el{' '}
                          {date(day, { day: 'numeric', month: 'long' })}
                        </p>
                      )}
                      {details.map(rule => (
                        <div key={rule.id}>
                          <strong>{rule.equipmentName}</strong>
                          <span>
                            {frequency[rule.frequency]} ·{' '}
                            {rule.window_start.slice(0, 5)} –{' '}
                            {rule.window_end.slice(0, 5)}
                          </span>
                          {extra && changes.includes(rule) && (
                            <em>Habilitada</em>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
            {!visible.length && <p>Sin programaciones</p>}
            <div className={s.row}>
              <b>Total</b>
              {dates.map(d => (
                <b key={d} data-day={d === day}>
                  {active(d).length}
                </b>
              ))}
            </div>
          </div>
        </section>
        <section className={s.annual} aria-label="Excepciones">
          <h3>Excepciones de {date(day, { month: 'long' }).toLowerCase()}</h3>
          {current.length ? (
            current.map(exceptionRow)
          ) : (
            <p>Sin excepciones este mes</p>
          )}
          {others.length > 0 && (
            <details>
              <summary>
                <ChevronDown size={15} />
                Otros meses de {year}
                <b>{others.length}</b>
              </summary>
              <div>{others.map(exceptionRow)}</div>
            </details>
          )}
        </section>
      </div>
      {editor && (
        <CalendarEditor
          {...editor}
          day={day}
          sites={sites}
          calendar={calendar}
          onClose={() => edit(null)}
          saved={(d, message) => {
            choose(d);
            setNotice(message);
            refresh();
          }}
        />
      )}
    </section>
  );
}
