'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { OperationDayOverrides } from './operation-day-overrides';
import {
  ChevronLeft,
  ChevronRight,
  ArrowRight,
  ArrowDownRight,
  ArrowUpRight,
  History,
  FileCheck2,
  ChevronDown,
} from 'lucide-react';
import { OperationTrend } from './operation-trend';
import styles from './operation-history.module.css';
import type { ClosureChange } from '@/lib/hvac-services';
import { operationHref } from '@/lib/property-checklist-routes';
import { getSupabaseClient } from '@/lib/supabase-browser';
import { formatDate, limaTimestamp } from '@/utils/date';
import { percent } from './property-metrics';

export interface Revision extends ClosureChange {
  day: string;
  reconstructed?: boolean;
  working_day?: boolean;
  has_activity?: boolean;
  coverage: number | null;
  assessed: number | null;
}
const button = 'font-semibold text-emerald-900 hover:underline';
const resultLabel = (value: number | null) =>
  value == null ? 'Sin evaluación' : percent(value);

function byUpload(changes: ClosureChange[]) {
  const grouped = new Map<string, ClosureChange[]>();
  for (const item of changes) {
    if (item.revision === 1) continue;
    // Legacy responses have no batch ID. Preserve their previous grouping.
    const id = item.technician_id
      ? JSON.stringify([item.technician_id, item.sync_batch_id ?? null])
      : 'unknown-' + item.revision;
    const group = grouped.get(id) ?? [];
    group.push(item);
    grouped.set(id, group);
  }
  return [...grouped.values()];
}
function changeCount(n: number) {
  return n === 1 ? '1 recálculo' : n + ' recálculos';
}
const shortDate = new Intl.DateTimeFormat('es-PE', {
  timeZone: 'America/Lima',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
function stamp(value?: string) {
  return value ? (
    <time dateTime={value} title={limaTimestamp(value)}>
      {shortDate.format(new Date(value))}
    </time>
  ) : (
    '—'
  );
}
export function ClosureChanges({
  changes,
  day,
  propertyId,
  inline = false,
}: {
  changes: ClosureChange[];
  day: string;
  propertyId?: string;
  inline?: boolean;
}) {
  if (!changes.length) return null;
  const groups = byUpload(changes);
  const back = propertyId
    ? encodeURIComponent(operationHref(propertyId) + '&cierre=' + day)
    : '';
  const delta = (
    <span className={styles.delta}>
      {resultLabel(changes[0].correction?.previous ?? null)}
      <ArrowRight size={15} aria-label="a" />
      <strong>{resultLabel(changes[changes.length - 1].percent)}</strong>
    </span>
  );
  const content = (
    <div className={styles.groups}>
      {groups.map((group, i) => {
        const count = new Set(
          group.map(x => x.asset_id ?? x.correction?.code ?? x.revision),
        ).size;
        const last = group.at(-1)!;
        return (
          <details
            className={styles.batch}
            key={group[0].revision}
            open={groups.length === 1 || group.length <= 3}>
            <summary>
              <span className={styles.sequence}>{i + 1}</span>
              <b>{group[0].technician || 'Técnico sin identificar'}</b>
              <span>{count === 1 ? '1 activo' : count + ' activos'}</span>
              {stamp(last.correction?.received ?? last.computed)}
              <ChevronDown size={15} aria-hidden />
            </summary>
            <div className={styles.changeList}>
              <div aria-hidden="true">
                <span>Activo</span>
                <span>Registro</span>
                <span>Sincronización</span>
                <span>Observaciones</span>
              </div>
              {group.map(({ revision, correction: c, location, observed }) => (
                <div key={revision}>
                  <div>
                    {propertyId && c?.response ? (
                      <Link
                        className={button}
                        href={
                          '/admin/checklist/' + c.response + '?returnTo=' + back
                        }>
                        {c.code || 'Ver respuesta'}
                      </Link>
                    ) : (
                      <b>{c?.code || '—'}</b>
                    )}
                    {location && (
                      <span className={styles.place}>{location}</span>
                    )}
                  </div>
                  <span>
                    <small>Registro </small>
                    {stamp(c?.submitted)}
                  </span>
                  <span>
                    <small>Sincronización </small>
                    {stamp(c?.received)}
                  </span>
                  <strong>
                    {observed ?? '—'}
                    <small> obs.</small>
                  </strong>
                </div>
              ))}
            </div>
          </details>
        );
      })}
    </div>
  );
  if (inline)
    return (
      <>
        <div className={styles.difference}>Operatividad {delta}</div>
        {content}
      </>
    );
  return (
    <details className={styles.changes}>
      <summary>
        {changeCount(groups.length)}
        {delta}
      </summary>
      {content}
    </details>
  );
}

export function startDay(end: string, count: number) {
  return new Date(Date.parse(end) - (count - 1) * 86400000)
    .toISOString()
    .slice(0, 10);
}
type Props = {
  propertyId: string;
  latest: string;
  earliest: string;
  from: string;
  to: string;
  onRange: (from: string, to: string) => void;
  sample?: Revision[];
  onSelect: (day: string) => void;
};
export function OperationHistory(props: Props) {
  const { latest, earliest, from, to, onRange } = props;
  const [start, setStart] = useState(from);
  const choices = [7, 15, 30, 90, 0];
  const match = choices.find(
    n => (n ? startDay(latest, n) : earliest) === from && to === latest,
  );
  const [end, setEnd] = useState(to);
  const valid =
    start && end && start.length === 10 && end.length === 10 && start <= end;
  const custom = start !== from || end !== to;
  return (
    <section className={styles.history}>
      <form
        className={styles.controls}
        onSubmit={e => {
          e.preventDefault();
          if (valid && custom) onRange(start, end);
        }}>
        <div
          className={styles.shortcuts}
          role="group"
          aria-label="Período hasta el último cierre">
          {choices.map(n => {
            const a = n ? startDay(latest, n) : earliest;
            return (
              <button
                key={n}
                type="button"
                aria-pressed={!custom && n === match}
                onClick={() => {
                  setStart(a);
                  setEnd(latest);
                  onRange(a, latest);
                }}>
                {n ? n + ' días' : 'Todo'}
              </button>
            );
          })}
        </div>
        <label>
          Desde
          <span
            className={styles.date}
            data-date={start ? formatDate(start) : undefined}>
            <input
              type="date"
              required
              value={start}
              onChange={e => setStart(e.target.value)}
            />
          </span>
        </label>
        <label>
          Hasta
          <span
            className={styles.date}
            data-date={end ? formatDate(end) : undefined}>
            <input
              type="date"
              required
              value={end}
              onChange={e => setEnd(e.target.value)}
            />
          </span>
        </label>
        <button
          className={styles.apply}
          type="submit"
          disabled={!valid || !custom}>
          Aplicar
        </button>
      </form>
      {start && end && start > end && (
        <p role="alert" className="text-sm text-red-800">
          La fecha inicial debe ser anterior o igual a la final.
        </p>
      )}
      <HistoryResults {...props} />
    </section>
  );
}

const comparisonDate = new Intl.DateTimeFormat('es-PE', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

function RangeChange({ first, last }: { first: Revision; last: Revision }) {
  const initial = percent(first.percent);
  const final = percent(last.percent);
  const same = initial === final;
  const up = (last.percent ?? 0) > (first.percent ?? 0);
  const Icon = same ? ArrowRight : up ? ArrowUpRight : ArrowDownRight;
  return (
    <div className={styles.range} aria-live="polite">
      {first.day !== last.day && (
        <>
          <div className={styles.endpoint}>
            <span>{initial}</span>
            <time dateTime={first.day}>
              {comparisonDate.format(Date.parse(first.day))}
            </time>
          </div>
          <span
            className={styles.direction}
            data-trend={same ? 'flat' : up ? 'up' : 'down'}>
            <Icon size={19} strokeWidth={2.4} aria-hidden />
            <span className="sr-only">
              {same ? 'Sin cambio' : up ? 'Subió a' : 'Bajó a'}
            </span>
          </span>
        </>
      )}
      <div className={styles.endpoint}>
        <strong>{final}</strong>
        <time dateTime={last.day}>
          {comparisonDate.format(Date.parse(last.day))}
        </time>
      </div>
    </div>
  );
}

function HistoryResults({ propertyId, from, to, onSelect, sample }: Props) {
  const [rows, setRows] = useState<Revision[] | undefined>(() =>
    sample?.filter(r => r.day >= from && r.day <= to),
  );
  const [error, setError] = useState(false);
  const [retry, reload] = useState(0);
  const table = useRef<HTMLDivElement>(null);
  const query = useSearchParams();
  const [expanded, setExpanded] = useState(query.get('fila') ?? '');
  const [pageIndex, setPage] = useState(0);
  const [focusDay, setFocusDay] = useState(expanded);
  function selectRow(day: string) {
    const url = new URL(window.location.href);
    if (day) url.searchParams.set('fila', day);
    else url.searchParams.delete('fila');
    window.history.replaceState(null, '', url);
    setExpanded(day);
  }
  useEffect(() => {
    if (!rows || !focusDay) return;
    const entry = table.current?.querySelector<HTMLButtonElement>(
      'button[aria-expanded="true"]',
    );
    if (entry) {
      entry.focus({ preventScroll: true });
      entry.scrollIntoView({ block: 'center' });
    }
  }, [focusDay, rows]);
  useEffect(() => {
    if (sample) return;
    let active = true;
    async function load() {
      try {
        const { data, error } = await getSupabaseClient().rpc(
          'get_operation_timeline',
          { p_property: propertyId, p_from: from, p_to: to },
        );
        if (error || !Array.isArray(data)) throw error;
        if (active) {
          setRows(data);
          setError(false);
        }
      } catch {
        if (active) setError(true);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [propertyId, from, to, retry, sample]);
  if (error)
    return (
      <p role="alert">
        No se pudo cargar el historial.{' '}
        <button
          className={button}
          onClick={() => {
            setError(false);
            reload(i => i + 1);
          }}>
          Reintentar
        </button>
      </p>
    );
  if (!rows)
    return (
      <p role="status" className={styles.empty}>
        Cargando cierres…
      </p>
    );
  if (!rows.length)
    return (
      <p className={styles.empty} role="status">
        No hay cierres del {formatDate(from)} al {formatDate(to)}.
      </p>
    );
  // The RPC orders days and revisions newest first. Chart one result per day.
  const byDay = new Map<string, Revision[]>();
  for (const row of rows) {
    const list = byDay.get(row.day) ?? [];
    list.push(row);
    byDay.set(row.day, list);
  }
  const days = Array.from(byDay.values(), list => list[0]);
  const ordered = [...days].reverse();
  const evaluated = ordered.filter(r => r.percent != null);
  const points = evaluated.filter(
    r => r.working_day !== false || r.has_activity !== false,
  );
  const first = points[0],
    last = points.at(-1);
  const size = 10;
  const total = Math.ceil(days.length / size);
  const index = days.findIndex(d => d.day === expanded);
  const page =
    index < 0 ? Math.min(pageIndex, total - 1) : Math.floor(index / size);
  const pages = Array.from({ length: total }, (_, i) => i).filter(
    i =>
      i === 0 ||
      i === total - 1 ||
      Math.abs(i - page) <= 1 ||
      (page === 0 && i === 2) ||
      (page === total - 1 && i === total - 3),
  );
  function go(i: number) {
    setPage(i);
    selectRow('');
    setFocusDay('');

    table.current?.focus({ preventScroll: true });
    table.current?.scrollIntoView({ block: 'start' });
  }
  return (
    <>
      <section className={styles.plot}>
        <div className={styles.title}>
          <div>
            <h2>Operatividad por cierre</h2>
            <p>
              {points.length === 1 ? '1 cierre' : points.length + ' cierres'}
            </p>
          </div>
          {first && last && <RangeChange first={first} last={last} />}
        </div>
        {!points.length && evaluated.length ? (
          <p className={styles.empty}>
            Solo hay evaluaciones en días no laborables sin actividad.
          </p>
        ) : (
          <OperationTrend
            days={points}
            onSelect={day => {
              selectRow(day);
              setFocusDay(day);
              if (day === focusDay)
                table.current
                  ?.querySelector('button[aria-expanded="true"]')
                  ?.scrollIntoView({ block: 'center' });
            }}
          />
        )}
      </section>
      {!sample && (
        <OperationDayOverrides
          key={propertyId}
          propertyId={propertyId}
          latest={to}
          onChange={() => reload(i => i + 1)}
        />
      )}
      <div
        className={styles.table}
        ref={table}
        tabIndex={-1}
        role="region"
        aria-label="Cierres diarios">
        <div className={styles.labels} aria-hidden>
          <span>Fecha de cierre</span>
          <span>Activos evaluados</span>
          <span>Operatividad</span>
          <span>Estado</span>
        </div>
        {days.slice(page * size, (page + 1) * size).map(row => (
          <article key={row.day} data-open={expanded === row.day}>
            <button
              className={styles.row}
              type="button"
              aria-label={'Ver cierre del ' + formatDate(row.day)}
              aria-describedby={'closure-' + row.day}
              aria-expanded={expanded === row.day}
              onClick={() => {
                setPage(page);
                setFocusDay('');
                selectRow(expanded === row.day ? '' : row.day);
              }}>
              <span>
                {formatDate(row.day)}
                <small className={styles.weekday}>
                  {
                    [
                      'Domingo',
                      'Lunes',
                      'Martes',
                      'Miércoles',
                      'Jueves',
                      'Viernes',
                      'Sábado',
                    ][new Date(row.day).getUTCDay()]
                  }
                </small>
              </span>
              <span>
                {row.assessed ?? '—'}
                <small> evaluados</small>
              </span>
              <strong
                data-empty={row.percent === null}
                id={'closure-' + row.day}>
                {row.percent === null ? 'Sin evaluación' : percent(row.percent)}
              </strong>
              <span className={styles.status} data-changed={row.revision > 1}>
                {row.revision > 1 ? (
                  <>
                    <History size={15} aria-hidden />
                    {changeCount(byUpload(byDay.get(row.day) ?? []).length)}
                  </>
                ) : (
                  <>
                    <FileCheck2 size={15} aria-hidden />
                    Original
                  </>
                )}
              </span>
              <ChevronRight size={16} aria-hidden />
            </button>
            {expanded === row.day && (
              <div className={styles.quick}>
                <div className={styles.quickHead}>
                  <span>
                    Cierre ·{' '}
                    {byDay.get(row.day)?.at(-1)?.reconstructed ? (
                      <time dateTime={row.day}>{formatDate(row.day)}</time>
                    ) : (
                      stamp(byDay.get(row.day)?.at(-1)?.computed)
                    )}
                  </span>
                  {row.coverage != null && row.percent != null && (
                    <span>Peso evaluado · {percent(row.coverage)}</span>
                  )}
                  <button
                    type="button"
                    className={styles.openDay}
                    onClick={() => onSelect(row.day)}>
                    Abrir cierre <ArrowRight size={15} aria-hidden />
                  </button>
                </div>
                <ClosureChanges
                  inline
                  day={row.day}
                  propertyId={sample ? undefined : propertyId}
                  changes={(byDay.get(row.day) ?? [])
                    .filter(item => item.revision > 1)
                    .reverse()}
                />
              </div>
            )}
          </article>
        ))}
        {days.length > size && (
          <div className={styles.pager}>
            <span aria-live="polite">
              {page * size + 1}–{Math.min((page + 1) * size, days.length)} de{' '}
              {days.length} cierres
            </span>
            <nav aria-label="Páginas de cierres">
              <button
                type="button"
                aria-label="Página anterior"
                disabled={!page}
                onClick={() => go(page - 1)}>
                <ChevronLeft size={16} />
              </button>
              {pages.map((i, j) => (
                <span key={i}>
                  {j > 0 && i > pages[j - 1] + 1 && <span aria-hidden>…</span>}
                  <button
                    type="button"
                    aria-label={'Página ' + (i + 1)}
                    aria-current={page === i ? 'page' : undefined}
                    onClick={() => go(i)}>
                    {i + 1}
                  </button>
                </span>
              ))}
              <button
                type="button"
                aria-label="Página siguiente"
                disabled={page === total - 1}
                onClick={() => go(page + 1)}>
                <ChevronRight size={16} />
              </button>
            </nav>
          </div>
        )}
      </div>
    </>
  );
}
