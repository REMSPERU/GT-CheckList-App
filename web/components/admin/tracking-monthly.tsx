'use client';
import Link from 'next/link';
import { TrackingInbox, useTrackingRead } from './tracking-inbox';
import { Fragment, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  Search,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  MessageSquareText,
} from 'lucide-react';
import { getSupabaseClient } from '@/lib/supabase-browser';
import { useLimaDay } from '@/hooks/use-checklist-report';
import { ReportPeriodControls } from './report-period-controls';
import {
  shiftDay,
  validDay,
  earliestChecklistDate,
} from '@/lib/checklist-period';
import { SearchableMultiSelectField } from '@/components/ui/searchable-multi-select-field';
import { LoadingPanel } from '@/components/ui/request-status';
import {
  options,
  states,
  monday,
  group,
  byTechnician,
  DayDetail,
  sentDate,
  type Data,
  type PersonDay,
} from './checklist-tracking';
import base from './checklist-tracking.module.css';
import s from './tracking-monthly.module.css';

type Change = (v: Record<string, string>) => void;
const fmt = (d: string, format: Intl.DateTimeFormatOptions) =>
  new Date(d + 'T12:00:00').toLocaleDateString('es-PE', format);
const monthName = (date: string) =>
  fmt(date, { month: 'long', year: 'numeric' }).replace(' de ', ' ');
const dateName = (d: string) =>
  fmt(d, { weekday: 'long', day: 'numeric', month: 'short' });
const limit = 31;
const earlier = (a: string, b: string) => (a < b ? a : b);
const nextMonth = (d: string) =>
  shiftDay(d.slice(0, 7) + '-01', 32).slice(0, 7) + '-01';
function rangeLabel(a: string, b: string) {
  const sameYear = a.slice(0, 4) === b.slice(0, 4);
  const start = fmt(a, {
    day: 'numeric',
    month: a.slice(0, 7) === b.slice(0, 7) ? undefined : 'short',
    year: sameYear ? undefined : 'numeric',
  });
  const finish = fmt(b, { day: 'numeric', month: 'short', year: 'numeric' });
  return a === b ? finish : start + ' – ' + finish;
}
const order = [1, 4, 3, 2];
function count(entries: PersonDay[], status: number) {
  return entries.filter(e => e.state === status).length;
}
function buckets(entries: PersonDay[]) {
  const result = new Map<string, PersonDay[]>();
  for (const e of entries) {
    const batch = result.get(e.key) ?? [];
    batch.push(e);
    result.set(e.key, batch);
  }
  return Array.from(result.values()).sort(
    (a, b) =>
      count(b, 1) - count(a, 1) || a[0].person.localeCompare(b[0].person, 'es'),
  );
}
async function loadPeriod(first: string, end: string, signal: AbortSignal) {
  const dates: string[] = [];
  for (let d = monday(first); d <= end; d = shiftDay(d, 7)) {
    const last = shiftDay(d, 6);
    dates.push(last > end ? end : last);
  }
  const weeks = await Promise.all(
    dates.map(async p_date => {
      const { data, error } = await getSupabaseClient()
        .rpc('checklist_tracking', { p_date })
        .abortSignal(signal);
      if (error || !data) throw Error('load');
      return data as Data;
    }),
  );
  const sites = weeks.flatMap(w =>
    group(
      w.items.filter(r => r.d >= first && r.d <= end),
      w.team,
    ),
  );
  return { sites, auditors: weeks[0].auditors };
}
type TrackingData = Awaited<ReturnType<typeof loadPeriod>>;
// Mantener visible la selección al pasar a un período sin registros.
function keepSelected(
  selected: ReturnType<typeof options>,
  available: [string, string][],
) {
  return options([
    ...selected.map(({ value, label }): [string, string] => [value, label]),
    ...available,
  ]);
}
function useSelection(target: string, initial: string) {
  const [sites, pick] = useState<ReturnType<typeof options>>([]);
  const [techs, choose] = useState<ReturnType<typeof options>>([]);
  const [auditors, assign] = useState<ReturnType<typeof options>>([]);
  const [key, open] = useState(target);
  const [search, find] = useState(initial);
  const [status, filter] = useState(0);
  return {
    search,
    find,
    sites,
    pick,
    techs,
    choose,
    auditors,
    assign,
    key,
    open,
    status,
    filter,
  };
}
export default function ChecklistTracking({
  initial,
  cutoff,
  auditor,
  change,
}: {
  auditor: boolean;
  initial: string;
  cutoff: string;
  change: Change;
}) {
  const today = useLimaDay();
  const params = useSearchParams();
  const requested = (params.get('mes') ?? '') + '-01';
  const anchor = params.get('fecha') || cutoff;
  const ref =
    validDay(anchor) && anchor <= today
      ? anchor
      : validDay(requested) && requested <= today
        ? earlier(shiftDay(nextMonth(requested), -1), today)
        : today;
  const mode = params.get('periodo');
  const period = mode === 'semana' || mode === 'personalizado' ? mode : 'mes';
  const from = params.get('desde') ?? '';
  const to = params.get('hasta') ?? '';
  const custom =
    period === 'personalizado' &&
    validDay(from) &&
    validDay(to) &&
    from <= to &&
    to <= today &&
    from >= shiftDay(to, 1 - limit);
  const first = custom
    ? from
    : period === 'semana'
      ? monday(ref) < earliestChecklistDate
        ? earliestChecklistDate
        : monday(ref)
      : ref.slice(0, 7) + '-01';
  const last = custom
    ? to
    : period === 'semana'
      ? shiftDay(monday(ref), 6)
      : shiftDay(nextMonth(first), -1);
  const end = earlier(last, today);
  const showPeriod = (name: string, date: string) =>
    change({
      periodo: name,
      caso: '',
      avisos: '',
      cutoff: '',
      buscar: '',
      fecha: date,
      mes: '',
      desde: name === 'personalizado' ? first : '',
      hasta: name === 'personalizado' ? end : '',
    });
  const notice = auditor ? params.get('caso') || '' : '';
  const selection = useSelection(notice.split('.')[0].slice(0, -10), initial);
  const rangeKey = first + '/' + end;
  const title = period === 'mes' ? 'Mes' : 'Semana';
  const next = shiftDay(last, 1);
  const previous = shiftDay(first, -1);
  const [editing, setEditing] = useState(false);
  const range = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const customButton = useRef<HTMLButtonElement>(null);
  function closeEditor() {
    setEditing(false);
    trigger.current?.focus({ preventScroll: true });
  }
  useEffect(() => {
    if (!editing || period !== 'personalizado') return;
    const outside = (event: Event) => {
      const target = event.target;
      if (
        target instanceof Node &&
        !range.current?.contains(target) &&
        !customButton.current?.contains(target)
      )
        setEditing(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeEditor();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', escape);
    trigger.current?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [editing, period]);
  const picker = (
    <div className={s.modes} role="group" aria-label="Período de seguimiento">
      {['Semana', 'Mes', 'Personalizado'].map(label => (
        <button
          key={label}
          ref={label === 'Personalizado' ? customButton : undefined}
          type="button"
          aria-pressed={period === label.toLowerCase()}
          onClick={() => {
            setEditing(label === 'Personalizado');
            if (period !== label.toLowerCase())
              showPeriod(label.toLowerCase(), end);
          }}>
          {label}
        </button>
      ))}
    </div>
  );
  const [retry, reload] = useState(0);
  const [result, set] = useState<{ rangeKey: string; data?: TrackingData }>();
  useEffect(() => {
    const ctl = new AbortController();
    let timer: number;
    let loading = false;
    async function refresh() {
      if (loading || document.hidden) return;
      loading = true;
      try {
        const data = await loadPeriod(first, end, ctl.signal);
        if (!ctl.signal.aborted) set({ rangeKey, data });
      } catch {
        if (!ctl.signal.aborted) set({ rangeKey });
      } finally {
        loading = false;
        if (!ctl.signal.aborted) timer = window.setTimeout(refresh, 60000);
      }
    }
    function resume() {
      window.clearTimeout(timer);
      void refresh();
    }
    document.addEventListener('visibilitychange', resume);
    void refresh();
    return () => {
      document.removeEventListener('visibilitychange', resume);
      window.clearTimeout(timer);
      ctl.abort();
    };
  }, [first, end, retry, rangeKey]);
  return (
    <div className={base.tracking + ' ' + s.monthly}>
      <div className={s.head}>
        <h2>Seguimiento</h2>
        {picker}
        {period !== 'personalizado' && (
          <div className={s.month}>
            <button
              aria-label={title + ' anterior'}
              disabled={!validDay(previous)}
              onClick={() => showPeriod(period, previous)}>
              <ChevronLeft size={16} />
            </button>
            <span>
              <CalendarDays size={15} />
              {period === 'mes' ? monthName(first) : rangeLabel(first, last)}
            </span>
            <button
              aria-label={title + ' siguiente'}
              disabled={next > today}
              onClick={() => showPeriod(period, next)}>
              <ChevronRight size={16} />
            </button>
          </div>
        )}
        {period === 'personalizado' && (
          <div className={s.range} ref={range}>
            <button
              type="button"
              ref={trigger}
              className={s.trigger}
              aria-expanded={editing}
              onClick={() => setEditing(!editing)}>
              <CalendarDays size={16} />
              {rangeLabel(first, end)}
              <ChevronDown size={15} />
            </button>
            {editing && (
              <div
                className={s.editor}
                role="group"
                aria-label="Editar rango de fechas">
                <div className={s.caption}>
                  <strong>Rango de fechas</strong>
                  <span>Hasta {limit} días</span>
                </div>
                <ReportPeriodControls
                  from={first}
                  to={end}
                  min={earliestChecklistDate}
                  max={today}
                  maxDays={limit}
                  onRange={(desde, hasta) => {
                    closeEditor();
                    change({
                      desde,
                      hasta,
                      fecha: hasta,
                      caso: '',
                      avisos: '',
                      cutoff: '',
                      buscar: '',
                    });
                  }}
                  action={() => (
                    <button
                      type="button"
                      className={s.cancel}
                      onClick={closeEditor}>
                      Cancelar
                    </button>
                  )}
                />
              </div>
            )}
          </div>
        )}
      </div>
      {auditor && (
        <TrackingInbox
          open={params.get('avisos') === '1'}
          onOpen={item => {
            change({
              fecha: item.work_day,
              periodo: 'mes',
              cutoff: '',
              desde: '',
              hasta: '',
              mes: '',
              caso:
                item.technician +
                item.property_id +
                item.work_day +
                '.' +
                item.id,
              avisos: '',
              buscar: '',
            });
          }}
        />
      )}
      {result?.rangeKey !== rangeKey ? (
        <LoadingPanel variant="chart">Consultando el período…</LoadingPanel>
      ) : !result.data ? (
        <div role="alert">
          No se pudo cargar el período.{' '}
          <button
            onClick={() => {
              set(undefined);
              reload(v => v + 1);
            }}>
            Reintentar
          </button>
        </div>
      ) : (
        <Report
          last={last}
          period={period}
          selection={selection}
          notice={notice}
          data={result.data}
          first={first}
          today={today}
          auditor={auditor}
        />
      )}
    </div>
  );
}
function Report({
  notice,
  data,
  first,
  last,
  period,
  selection,
  today,
  auditor,
}: {
  notice: string;
  data: TrackingData;
  first: string;
  last: string;
  period: string;
  selection: ReturnType<typeof useSelection>;
  today: string;
  auditor: boolean;
}) {
  const {
    search,
    find,
    sites,
    pick,
    techs,
    choose,
    auditors,
    assign,
    key,
    open,
    status,
    filter,
  } = selection;
  const normalized = (text: string) =>
    text
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();

  const siteIds = sites.map(o => o.value);
  const techIds = techs.map(o => o.value);
  const auditorIds = auditors.map(o => o.value);
  const query = normalized(search.trim());
  const allowed = data.sites.filter(
    r =>
      !auditors.length ||
      data.auditors.some(
        a => auditorIds.includes(a.id) && a.sites.includes(r.id),
      ),
  );
  const visible = allowed.filter(r => !sites.length || siteIds.includes(r.id));
  const people = byTechnician(visible, today);
  const siteOptions = keepSelected(
    sites,
    allowed.map(e => [e.id, e.name]),
  );
  const techOptions = keepSelected(
    techs,
    people.map(e => [e.tech, e.person]),
  );
  const auditorOptions = keepSelected(
    auditors,
    data.auditors.map(a => [a.id, a.name]),
  );
  const entries = people
    .filter(r => normalized(r.person + ' ' + r.site.name).includes(query))
    .filter(r => !techs.length || techIds.includes(r.tech))
    .sort((a, b) => a.d.localeCompare(b.d));
  const rows = buckets(entries).filter(row => !status || count(row, status));
  const missing = visible.filter(
    r => !r.team.length && normalized(r.name).includes(query),
  );
  const missingSites = options(missing.map(r => [r.id, r.name]));
  return (
    <>
      <div className={base.tools} data-admin={!auditor}>
        <label className={base.search}>
          <Search size={16} />
          <input
            type="search"
            value={search}
            placeholder="Buscar técnico o inmueble"
            aria-label="Buscar técnico o inmueble"
            onChange={e => {
              find(e.target.value);
              open('');
              filter(0);
            }}
          />
        </label>
        <SearchableMultiSelectField
          values={siteIds}
          options={siteOptions}
          onChange={v => {
            pick(siteOptions.filter(o => v.includes(o.value)));
            choose([]);
          }}
          placeholder="Todos los inmuebles"
          groupSelection
        />
        <SearchableMultiSelectField
          values={techIds}
          options={techOptions}
          onChange={v => choose(techOptions.filter(o => v.includes(o.value)))}
          placeholder="Todos los técnicos"
          groupSelection
        />
        {!auditor && (
          <SearchableMultiSelectField
            values={auditorIds}
            options={auditorOptions}
            onChange={v => {
              assign(auditorOptions.filter(o => v.includes(o.value)));
              pick([]);
              choose([]);
            }}
            placeholder="Todos los auditores"
            groupSelection
          />
        )}
      </div>
      <div className={s.counts}>
        {[0, ...order].map(n => (
          <button
            key={n}
            data-tone={n}
            aria-pressed={status === n}
            onClick={() => {
              filter(status === n ? 0 : n);
              open('');
            }}>
            <span>
              {!!n && <i />}
              {n
                ? states[n]
                : period === 'mes'
                  ? 'Total del mes'
                  : period === 'semana'
                    ? 'Total semanal'
                    : 'Total del período'}
            </span>
            <b>{n ? count(entries, n) : entries.length}</b>
          </button>
        ))}
      </div>
      {!entries.length ? (
        <div className={s.empty}>
          Sin técnicos con diarios programados para esta selección.
        </div>
      ) : !rows.length ? (
        <div className={s.empty}>Sin registros en este estado.</div>
      ) : (
        <section aria-label="Seguimiento por técnico" className={s.card}>
          <div className={s.labels}>
            <span>{sites.length === 1 ? 'Técnico' : 'Técnico e inmueble'}</span>
            <span>Distribución de días</span>
            <span>Con diarios</span>
            <span>Justificados</span>
            <span>En curso</span>
            <span>Por justificar</span>
          </div>
          {rows.map(row => {
            const e = row[0];
            return (
              <Fragment key={e.key}>
                <button
                  className={s.row}
                  aria-expanded={key === e.key}
                  onClick={() => open(key === e.key ? '' : e.key)}>
                  <span className={s.person}>
                    <ChevronRight size={15} />
                    <span>
                      {e.person}
                      {sites.length !== 1 && <small>{e.site.name}</small>}
                    </span>
                  </span>
                  <span className={s.bar}>
                    {[3, 4, 2, 1].map(n => (
                      <i
                        key={n}
                        data-tone={n}
                        style={{ flex: count(row, n) }}
                      />
                    ))}
                  </span>
                  <span>{count(row, 3)}</span>
                  <span>{count(row, 4)}</span>
                  <span>{count(row, 2)}</span>
                  <b className={count(row, 1) ? s.warn : ''}>{count(row, 1)}</b>
                </button>
                {key === e.key && (
                  <Timeline
                    notice={notice}
                    key={first + last}
                    row={row}
                    first={first}
                    last={last}
                    period={period}
                    status={status}
                  />
                )}
              </Fragment>
            );
          })}
        </section>
      )}
      {!!missing.length && !techs.length && (
        <details className={s.missing}>
          <summary>
            Sin técnico asignado · {missingSites.length}{' '}
            {missingSites.length === 1 ? 'inmueble' : 'inmuebles'}
          </summary>
          {missingSites.map(o => (
            <p key={o.value}>
              <Link
                href={
                  '/admin/inmuebles/' +
                  o.value +
                  '?tab=checklists&range=day&cutoff=' +
                  missing.find(r => r.id === o.value)?.d
                }>
                {o.label}
              </Link>{' '}
              ·{' '}
              {missing
                .filter(r => r.id === o.value)
                .map(r => r.d)
                .sort()
                .map(d => fmt(d, { day: 'numeric', month: 'short' }))
                .join(', ')}
            </p>
          ))}
        </details>
      )}
    </>
  );
}
function Timeline({
  notice,
  row,
  first,
  last,
  period,
  status,
}: {
  notice: string;
  row: PersonDay[];
  first: string;
  last: string;
  period: string;
  status: number;
}) {
  const today = useLimaDay();
  const notes = row.filter(e => e.reason).reverse();
  const match = row.find(e => e.key + e.d === notice.split('.')[0]);
  const [day, pick] = useState(
    match?.d ??
      (status ? row.find(e => e.state === status) : notes[0])?.d ??
      row[row.length - 1].d,
  );
  const [expanded, show] = useState(!!match);
  const selected = row.find(e => e.d === day) ?? row[0];
  const focused = selected === match && expanded;
  useTrackingRead(notice, focused);
  useEffect(() => {
    if (match?.d)
      document
        .getElementById('tracking-detail')
        ?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [match?.d]);
  const offset = (new Date(first).getUTCDay() + 6) % 7;
  const length =
    1 + Math.round((Date.parse(last) - Date.parse(first)) / 86400000);
  const choose = (date: string) => {
    pick(date);
  };
  return (
    <div id={focused ? 'tracking-detail' : undefined} className={s.detail}>
      <div className={s.split}>
        <div className={s.dates}>
          <h4>
            {period === 'mes' ? monthName(first) : rangeLabel(first, last)}
          </h4>
          <div className={s.grid}>
            {['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].map(d => (
              <small key={d}>{d}</small>
            ))}
            {Array.from({ length }, (_, j) => {
              const date = shiftDay(first, j),
                entry = row.find(e => e.d === date);
              return (
                <button
                  key={date}
                  disabled={!entry}
                  style={j === 0 ? { gridColumnStart: offset + 1 } : undefined}
                  data-tone={entry?.state}
                  aria-pressed={date === selected.d}
                  title={
                    dateName(date) + (entry ? ' · ' + states[entry.state] : '')
                  }
                  onClick={() => choose(date)}
                  aria-label={
                    dateName(date) + (entry ? ' · ' + states[entry.state] : '')
                  }>
                  {Number(date.slice(-2))}
                  {date.endsWith('-01') && j > 0 && (
                    <sup>{fmt(date, { month: 'short' }).replace('.', '')}</sup>
                  )}
                </button>
              );
            })}
          </div>
        </div>
        <div className={s.notes}>
          <h4>
            <MessageSquareText size={16} />
            Justificaciones <span>{notes.length}</span>
          </h4>
          <div className={s.list}>
            {!notes.length && <p>Sin justificaciones en este período.</p>}
            {notes.map(e => (
              <button
                key={e.d}
                aria-pressed={e.d === selected.d}
                onClick={() => choose(e.d)}>
                <b>{fmt(e.d, { day: 'numeric', month: 'short' })}</b>
                <span>{e.reason?.message}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
      <button
        className={s.selected}
        aria-expanded={expanded}
        onClick={() => show(!expanded)}>
        <strong>{dateName(selected.d)}</strong>
        <span data-tone={selected.state}>
          <i />
          {selected.n
            ? selected.n + (selected.n === 1 ? ' diario' : ' diarios')
            : states[selected.state]}
        </span>
        {selected.reason && (
          <small>
            {selected.n ? 'Justificación previa' : 'Enviada'} ·{' '}
            {sentDate.format(new Date(selected.reason.sent))}
          </small>
        )}
        <b>
          Detalle del día <ChevronRight size={15} />
        </b>
      </button>
      {expanded && <DayDetail entry={selected} today={today} />}
    </div>
  );
}
