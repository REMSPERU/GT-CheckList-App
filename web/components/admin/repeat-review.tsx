import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock3,
} from 'lucide-react';
import { limaDay } from '@/lib/checklist-period';
import { propertyChecklistResponseHref } from '@/lib/property-checklist-routes';
import type { RepeatSignal } from '@/services/admin/checklist.service';
import { ViewChecklistLink } from './view-checklist-link';
import s from './repeat-review.module.css';

const format = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('es-PE', { ...options, timeZone: 'America/Lima' });
const month = format({ month: 'long', year: 'numeric' });
const date = format({ day: 'numeric', month: 'short' });
const full = format({ day: 'numeric', month: 'short', year: 'numeric' });
const time = format({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const weekday = format({ weekday: 'short' });
const dayOf = (at: string) => limaDay(new Date(at));
const key = (row: RepeatSignal) =>
  [row.site, row.equipo_id, row.kind, row.episode].join(':');
// Wording alone cannot establish the cause of a fault.
function wording(note: string | null) {
  return (
    note
      ?.toLocaleLowerCase('es-PE')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim() || ''
  );
}
function reportLabel(row: RepeatSignal, index: number) {
  const current = row.events[index],
    previous = row.events[index + 1];
  const down = row.kind === 'down';
  if (!previous)
    return row.episode > 1
      ? down
        ? 'Nueva inoperatividad'
        : 'Nueva observación'
      : 'Primer reporte';
  const a = wording(current.note),
    b = wording(previous.note);
  if (!a || !b) return down ? 'Sigue inoperativo' : 'Pregunta observada';
  return a === b ? 'Misma descripción' : 'Cambió la descripción';
}
const size = 8;
function duration(start: string, end: number, precise = false) {
  const minutes = Math.max(0, Math.floor((end - Date.parse(start)) / 60000));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor(minutes / 60) % 24;
  return (
    [
      days && days + ' d',
      hours && hours + ' h',
      (!days || precise) && minutes % 60 && (minutes % 60) + ' min',
    ]
      .filter(Boolean)
      .join(' ') || '< 1 min'
  );
}

function Incident({
  row,
  days,
  expanded,
  focus,
  toggle,
  property,
  back,
  now,
  groupedAsset,
}: {
  row: RepeatSignal;
  days: string[];
  expanded: boolean;
  focus: string;
  toggle: (day: string) => void;
  property: string;
  back: string;
  now: number;
  groupedAsset: boolean;
}) {
  const log = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!expanded || !focus) return;
    const reduced = window.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches;
    const timer = window.setTimeout(
      () =>
        log.current?.querySelector('[data-focus="true"]')?.scrollIntoView({
          block: 'nearest',
          behavior: reduced ? 'instant' : 'smooth',
        }),
      reduced ? 0 : 245,
    );
    return () => window.clearTimeout(timer);
  }, [expanded, focus]);
  function checklistHref(id: string) {
    const target =
      back +
      (back.includes('?') ? '&' : '?') +
      'incidencia=' +
      id +
      '&senal=' +
      encodeURIComponent(row.kind);
    return property
      ? propertyChecklistResponseHref(property, id, target)
      : '/admin/checklist/' + id + '?returnTo=' + encodeURIComponent(target);
  }
  const latest = row.events[0],
    first = row.events[row.events.length - 1];
  const down = row.kind === 'down';
  const closed = latest.recovered;
  const grouped = new Map<string, typeof row.events>();
  for (const e of row.events) {
    const day = dayOf(e.at);
    const list = grouped.get(day);
    if (list) list.push(e);
    else grouped.set(day, [e]);
  }
  if (!days.some(d => grouped.has(d))) return null;
  const elapsed = duration(first.at, closed ? Date.parse(latest.at) : now);
  const recovery = down ? 'Volvió a operar' : 'Verificación conforme';
  const status = down
    ? closed
      ? 'Recuperado'
      : 'Inoperativo'
    : closed
      ? 'Conforme'
      : 'Con observaciones';
  return (
    <div className={s.block} data-open={expanded} data-down={down}>
      <div className={s.row}>
        <button
          className={s.asset}
          aria-expanded={expanded}
          onClick={() => toggle('')}>
          <ChevronDown size={16} />
          <span>
            <b>
              {groupedAsset ? (down ? 'Inoperatividad' : row.topic) : row.code}
            </b>
            <small>
              {!property && !groupedAsset && row.building + ' · '}
              {!groupedAsset && !down && row.topic + ' · '}
              {row.episode > 1 ? 'Nuevo episodio · ' : ''}
              {row.n === 1 ? '1 reporte' : row.n + ' reportes'}
            </small>
          </span>
        </button>
        <div className={s.status} data-closed={closed}>
          <b>{status}</b>
        </div>
        <div
          className={s.elapsed}
          title={
            (closed ? 'Hasta la verificación' : 'Desde el primer reporte') +
            ' · ' +
            duration(first.at, closed ? Date.parse(latest.at) : now, true)
          }>
          <span>
            <Clock3 aria-hidden size={14} />
            {elapsed}
          </span>
          <small>
            {closed
              ? 'Hasta el ' + date.format(new Date(latest.at))
              : 'Sin cierre'}
          </small>
        </div>
        <div className={s.days}>
          {days.map(d => {
            const items = grouped.get(d);
            if (!items)
              return (
                <span key={d} aria-hidden>
                  —
                </span>
              );
            const item = items[0];
            const title = items
              .map(
                e =>
                  time.format(new Date(e.at)) +
                  ' · ' +
                  (e.recovered ? recovery : e.note || row.topic),
              )
              .join(' / ');
            return (
              <button
                key={d}
                aria-pressed={expanded && focus === d}
                data-ok={item.recovered}
                aria-label={
                  row.code +
                  ' · ' +
                  full.format(new Date(item.at)) +
                  ' · ' +
                  title
                }
                title={title}
                onClick={() => toggle(d)}>
                {item.recovered ? (
                  <Check size={16} />
                ) : items.length > 1 ? (
                  items.length
                ) : (
                  <i />
                )}
              </button>
            );
          })}
        </div>
      </div>
      <div className={s.reveal} inert={!expanded}>
        <div>
          <div className={s.log} ref={log}>
            {row.previous_recovery && (
              <header>
                {down ? 'Volvió a operar' : 'Pregunta conforme'} el{' '}
                {full.format(new Date(row.previous_recovery))} a las{' '}
                {time.format(new Date(row.previous_recovery))}
              </header>
            )}
            {row.events.map((e, index) => (
              <div
                key={e.id}
                data-focus={focus === dayOf(e.at)}
                data-ok={e.recovered}>
                <time dateTime={e.at} title={full.format(new Date(e.at))}>
                  <b>{date.format(new Date(e.at))}</b>
                  <span>{time.format(new Date(e.at))}</span>
                </time>
                <div>
                  <b>
                    {e.recovered
                      ? recovery
                      : e.note?.trim() ||
                        (down ? 'Sin motivo registrado' : 'Sin comentario')}
                  </b>
                  {(!e.recovered || e.note) && (
                    <p>{e.recovered ? e.note : reportLabel(row, index)}</p>
                  )}
                </div>
                <ViewChecklistLink href={checklistHref(e.id)} />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function RepeatReview({
  rows,
  property,
  back,
}: {
  rows: RepeatSignal[];
  property: string;
  back: string;
}) {
  const params = useSearchParams();
  const event = params.get('incidencia');
  const restored = rows.find(
    r =>
      r.events.some(e => e.id === event) &&
      (!params.get('senal') || params.get('senal') === r.kind),
  );
  const [open, setOpen] = useState(restored ? key(restored) : '');
  const [focus, setFocus] = useState(() => {
    const e = restored?.events.find(e => e.id === event);
    return e ? dayOf(e.at) : '';
  });
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(timer);
  }, []);
  const dates = [...new Set(rows.flatMap(r => r.events.map(e => dayOf(e.at))))]
    .sort()
    .reverse();
  const [offset, setOffset] = useState(() =>
    Math.max(0, Math.floor(dates.indexOf(focus) / size)),
  );
  if (!dates.length) return null;
  const index = Math.min(offset, Math.ceil(dates.length / size) - 1);
  const days = dates.slice(index * size, (index + 1) * size).reverse();
  const multiMonth = days[0].slice(0, 7) !== days[days.length - 1].slice(0, 7);
  const groups = new Map<string, RepeatSignal[]>();
  for (const row of rows) {
    if (!row.events.some(e => days.includes(dayOf(e.at)))) continue;
    const asset = row.site + ':' + row.equipo_id;
    const group = groups.get(asset);
    if (group) group.push(row);
    else groups.set(asset, [row]);
  }
  const range = month.formatRange(
    new Date(days[0] + 'T12:00Z'),
    new Date(days[days.length - 1] + 'T12:00Z'),
  );
  function move(step: number) {
    setOffset(index + step);
    setFocus('');
    setOpen('');
  }
  return (
    <section
      className={s.panel}
      aria-label="Fallas recurrentes"
      style={{ '--days': days.length } as React.CSSProperties}>
      <header>
        <h3>Fallas recurrentes</h3>
        <div className={s.range}>
          {dates.length > size && (
            <button
              aria-label="Fechas anteriores"
              disabled={(index + 1) * size >= dates.length}
              onClick={() => move(1)}>
              <ChevronLeft size={16} />
            </button>
          )}
          <CalendarDays size={15} />
          <span aria-live="polite">{range}</span>
          {dates.length > size && (
            <button
              aria-label="Fechas siguientes"
              disabled={!index}
              onClick={() => move(-1)}>
              <ChevronRight size={16} />
            </button>
          )}
        </div>
      </header>
      <div className={s.body}>
        <div className={s.head}>
          <span>Activo y revisión</span>
          <span>Último estado</span>
          <span>Tiempo</span>
          <div className={s.days}>
            {days.map(d => (
              <time
                key={d}
                dateTime={d}
                title={full.format(new Date(d + 'T12:00Z'))}>
                {multiMonth ? (
                  date.format(new Date(d + 'T12:00Z'))
                ) : (
                  <>
                    {weekday.format(new Date(d + 'T12:00Z'))}{' '}
                    <b>{Number(d.slice(-2))}</b>
                  </>
                )}
              </time>
            ))}
          </div>
        </div>
        {Array.from(groups, ([asset, group]) => {
          const together = group.length > 1;
          const openCount = group.filter(r => !r.events[0].recovered).length;
          return (
            <div key={asset} data-group={together}>
              {together && (
                <div className={s.group}>
                  <b>{group[0].code}</b>
                  {!property && <span>{group[0].building}</span>}
                  <span>
                    {openCount === 0
                      ? 'Sin pendientes'
                      : openCount === 1
                        ? '1 pendiente'
                        : openCount + ' pendientes'}
                  </span>
                </div>
              )}
              {group.map(row => {
                const id = key(row);
                return (
                  <Incident
                    key={id}
                    row={row}
                    expanded={open === id}
                    days={days}
                    property={property}
                    back={back}
                    groupedAsset={together}
                    now={now}
                    focus={open === id ? focus : ''}
                    toggle={d => {
                      setOpen(!d && open === id ? '' : id);
                      setFocus(open === id && focus === d ? '' : d);
                    }}
                  />
                );
              })}
            </div>
          );
        })}
      </div>
    </section>
  );
}
