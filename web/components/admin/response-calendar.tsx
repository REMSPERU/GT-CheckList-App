'use client';

import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  X,
} from 'lucide-react';
import { earliestChecklistDate, shiftDay } from '@/lib/checklist-period';
import { calendar } from './checklist-review';
import picker from './closure-picker.module.css';
import s from './response-calendar.module.css';

interface ResponseCalendarProps {
  days: { day: string; count: number }[];
  day: string;
  from: string;
  to: string;
  today: string;
  onDay: (day: string) => void;
  onPeriod: (from: string, to: string) => void;
}

const months = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];
const asDate = (iso: string) => new Date(iso + 'T12:00:00-05:00');
const pad = (n: number) => String(n).padStart(2, '0');
const short = (iso: string) =>
  Number(iso.slice(8)) +
  ' ' +
  months[Number(iso.slice(5, 7)) - 1].slice(0, 3) +
  ' ' +
  iso.slice(0, 4);
function dateLabel(day: string, from: string, to: string) {
  if (day) return short(day);
  if (!from || !to) return 'Fechas';
  if (from === to) return short(from);
  if (from.slice(0, 7) === to.slice(0, 7))
    return Number(from.slice(8)) + ' – ' + short(to);
  const compact = (iso: string) => iso.slice(2).split('-').reverse().join('/');
  return compact(from) + ' – ' + compact(to);
}
const ordered = (a: string, b: string) => (a < b ? [a, b] : [b, a]);

/** Calendar days reflect registered responses, independent of the selected period. */
export function ResponseCalendar(props: ResponseCalendarProps) {
  const { day, days, from, to, onPeriod } = props;
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const id = useId();
  const selected = !!day || !!(from && to);
  const label = dateLabel(day, from, to);
  function close() {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }

  // The report sits inside a container query and may scroll independently.
  useLayoutEffect(() => {
    if (!open) return;
    const panel = popup.current,
      control = trigger.current?.parentElement;
    if (!panel || !control) return;
    let anchor: number | undefined;
    function position() {
      if (!panel || !control) return;
      const box = control.getBoundingClientRect();
      const viewport = window.visualViewport;
      const height = viewport?.height ?? window.innerHeight;
      const width = viewport?.width ?? window.innerWidth;
      const top = viewport?.offsetTop ?? 0;
      const left = viewport?.offsetLeft ?? 0;
      const maxHeight = height - 24;
      panel.style.maxHeight = maxHeight + 'px';
      const h = panel.offsetHeight;
      // Keep the header still when switching between years, months and days.
      anchor ??=
        box.bottom + 6 + h <= top + height - 12
          ? box.height + 6
          : box.top - 6 - h >= top + 12
            ? -6 - h
            : top + (height - h) / 2 - box.top;
      const y = Math.max(
        top + 12,
        Math.min(box.top + anchor, top + height - h - 12),
      );
      panel.style.top = Math.round(y) + 'px';
      panel.style.left =
        Math.round(
          Math.min(
            left + width - panel.offsetWidth - 12,
            Math.max(left + 12, box.right - panel.offsetWidth),
          ),
        ) + 'px';
    }
    function outside(event: Event) {
      if (
        event.target instanceof Node &&
        !panel?.contains(event.target) &&
        !control?.contains(event.target)
      )
        setOpen(false);
    }
    position();
    panel.focus({ preventScroll: true });
    const observer = new ResizeObserver(position);
    observer.observe(panel);
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    window.visualViewport?.addEventListener('resize', position);
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', outside, true);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', position, true);
      window.visualViewport?.removeEventListener('resize', position);
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('focusin', outside, true);
    };
  }, [open]);

  return (
    <div
      className={picker.picker + ' ' + s.control}
      data-enabled={selected}
      onKeyDown={e => {
        if (open && e.key === 'Escape') {
          e.preventDefault();
          close();
        }
      }}>
      <button
        type="button"
        ref={trigger}
        aria-label="Fechas de las respuestas"
        aria-haspopup="dialog"
        aria-controls={open ? id : undefined}
        aria-expanded={open}
        disabled={!days.length && !selected}
        title={label}
        className={picker.trigger + ' ' + s.trigger}
        onClick={() => setOpen(v => !v)}>
        <CalendarDays size={16} aria-hidden />
        <span>{label}</span>
        {!selected && <ChevronDown size={15} aria-hidden />}
      </button>
      {selected && (
        <button
          type="button"
          aria-label="Quitar filtro de fecha"
          onClick={() => {
            close();
            onPeriod('', '');
          }}>
          <X size={15} />
        </button>
      )}
      {open &&
        createPortal(
          <div
            className={picker.picker + ' ' + picker.calendar + ' ' + s.panel}
            ref={popup}
            role="dialog"
            aria-label="Fechas de las respuestas"
            id={id}
            tabIndex={-1}>
            <CalendarPanel {...props} close={close} />
          </div>,
          document.body,
        )}
    </div>
  );
}

function CalendarPanel({
  days,
  day,
  from,
  to,
  today,
  onDay,
  onPeriod,
  close,
}: ResponseCalendarProps & { close: () => void }) {
  const latest = days.at(-1)?.day;
  const [active, setActive] = useState(() =>
    (day || to || latest || today).slice(0, 7),
  );
  const [mode, setMode] = useState<'day' | 'range'>(
    !day && from && to && from !== to ? 'range' : 'day',
  );
  const [level, setLevel] = useState<'days' | 'months' | 'years'>('days');
  const [start, setStart] = useState('');
  const [hover, setHover] = useState('');
  const range = mode === 'range';
  const { counts, available } = useMemo(
    () => ({
      counts: new Map(days.map(d => [d.day, d.count])),
      available: new Set(days.map(d => d.day.slice(0, 7))),
    }),
    [days],
  );
  const history = [...available];
  const year = Number(active.slice(0, 4)),
    month = Number(active.slice(5, 7));
  const firstYear = Number(
    [days[0]?.day, from, day, today].filter(Boolean).sort()[0].slice(0, 4),
  );
  const lastYear = Number(today.slice(0, 4));
  const years = Array.from(
    { length: lastYear - firstYear + 1 },
    (_, i) => lastYear - i,
  );
  const before = range
    ? month === 1
      ? year - 1 + '-12'
      : year + '-' + pad(month - 1)
    : history.findLast(m => m < active);
  const after = range
    ? month === 12
      ? year + 1 + '-01'
      : year + '-' + pad(month + 1)
    : history.find(m => m > active);
  const offset = (new Date(year, month - 1, 1).getDay() + 6) % 7;
  const length = new Date(year, month, 0).getDate();
  const [low, high] = start ? ordered(start, hover || start) : [from, to];
  function navigate(target: string, next: 'days' | 'months' = 'days') {
    setActive(target);
    setLevel(next);
    setHover('');
  }
  function choose(date: string) {
    if (range && !start) {
      setStart(date);
      setHover('');
      return;
    }
    close();
    if (range) {
      const [a, b] = ordered(start, date);
      onPeriod(a, b);
    } else onDay(date);
  }
  return (
    <>
      <div className={s.header}>
        <div className={s.modes} role="group" aria-label="Tipo de selección">
          {(['day', 'range'] as const).map(key => (
            <button
              key={key}
              type="button"
              aria-pressed={mode === key}
              onClick={() => {
                setMode(key);
                setStart('');
                setHover('');
                setLevel('days');
              }}>
              {key === 'day' ? 'Día' : 'Rango'}
            </button>
          ))}
        </div>
        <button type="button" aria-label="Cerrar calendario" onClick={close}>
          <X size={16} />
        </button>
      </div>
      {range && (
        <div className={s.shortcuts} role="group" aria-label="Últimos días">
          {[7, 15, 30, 90].map(n => {
            const since = shiftDay(today, 1 - n);
            return (
              <button
                type="button"
                key={n}
                aria-pressed={!start && from === since && to === today}
                onClick={() => {
                  close();
                  onPeriod(since, today);
                }}>
                {n} días
              </button>
            );
          })}
        </div>
      )}
      <div className={picker.month + ' ' + s.heading}>
        <button
          type="button"
          disabled={!before || before < firstYear + '-01'}
          aria-label="Mes anterior"
          onClick={() => before && navigate(before)}>
          <ChevronLeft size={16} />
        </button>
        <div aria-live="polite">
          <button
            type="button"
            aria-label="Elegir mes"
            aria-expanded={level === 'months'}
            onClick={() => setLevel(level === 'months' ? 'days' : 'months')}>
            <span>{months[month - 1]}</span>
            <ChevronDown size={13} />
          </button>
          <button
            type="button"
            aria-label="Elegir año"
            aria-expanded={level === 'years'}
            onClick={() => setLevel(level === 'years' ? 'days' : 'years')}>
            {year}
            <ChevronDown size={13} />
          </button>
        </div>
        <button
          type="button"
          disabled={!after || after > today.slice(0, 7)}
          aria-label="Mes siguiente"
          onClick={() => after && navigate(after)}>
          <ChevronRight size={16} />
        </button>
      </div>
      {level === 'years' ? (
        <div className={s.options} role="group" aria-label="Años">
          {years.map(y => (
            <button
              key={y}
              type="button"
              disabled={!range && !history.some(m => m.startsWith(y + '-'))}
              aria-pressed={y === year}
              onClick={() =>
                navigate(
                  y +
                    '-' +
                    pad(
                      y === lastYear
                        ? Math.min(month, Number(today.slice(5, 7)))
                        : month,
                    ),
                  'months',
                )
              }>
              {y}
            </button>
          ))}
        </div>
      ) : level === 'months' ? (
        <div className={s.options} role="group" aria-label="Meses">
          {months.map((name, i) => {
            const target = year + '-' + pad(i + 1);
            return (
              <button
                key={name}
                type="button"
                aria-label={name}
                disabled={
                  target > today.slice(0, 7) ||
                  (!range && !available.has(target))
                }
                aria-pressed={target === active}
                onClick={() => navigate(target)}>
                {name.slice(0, 3)}
              </button>
            );
          })}
        </div>
      ) : (
        <div
          className={picker.days + ' ' + s.days}
          onPointerLeave={() => setHover('')}>
          {['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((label, i) => (
            <small key={i} aria-hidden>
              {label}
            </small>
          ))}
          {Array.from({ length }, (_, i) => {
            const date = active + '-' + pad(i + 1);
            const count = counts.get(date) ?? 0;
            const text =
              calendar.format(asDate(date)) +
              ', ' +
              count +
              (count === 1 ? ' respuesta' : ' respuestas');
            const selected = range
              ? date === low || date === high
              : date === day;
            return (
              <button
                type="button"
                key={date}
                aria-label={text}
                title={text}
                style={i === 0 ? { gridColumnStart: offset + 1 } : undefined}
                disabled={
                  date < earliestChecklistDate ||
                  date > today ||
                  (!range && !count)
                }
                data-active={count > 0}
                data-between={range && !!low && date > low && date < high}
                aria-pressed={selected}
                aria-current={date === today ? 'date' : undefined}
                onPointerEnter={event => {
                  if (start && event.pointerType === 'mouse') setHover(date);
                }}
                onClick={() => choose(date)}>
                {i + 1}
              </button>
            );
          })}
        </div>
      )}
      {range ? (
        <div className={s.hint} role="status">
          {start ? (
            <>
              <b>{short(start)}</b> —{' '}
              {hover ? short(hover) : 'Elige la fecha final'}
            </>
          ) : (
            'Elige la fecha inicial'
          )}
        </div>
      ) : (
        latest && (
          <button
            type="button"
            className={picker.latest}
            onClick={() => choose(latest)}>
            Último registro <b>{short(latest)}</b>
          </button>
        )
      )}
    </>
  );
}
