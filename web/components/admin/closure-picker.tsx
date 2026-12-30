'use client';
import { useId, useRef, useState } from 'react';
import {
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { shiftDay } from '@/lib/checklist-period';
import styles from './closure-picker.module.css';

const format = (day: string, options: Intl.DateTimeFormatOptions) =>
  new Date(day + 'T12:00:00').toLocaleDateString('es-PE', options);
const shortDate = (day: string) =>
  format(day, { day: 'numeric', month: 'short', year: 'numeric' }).replaceAll(
    ' de ',
    ' ',
  );
const weekdays = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];

export function ClosurePicker({
  days,
  selected,
  onChange,
  label = 'Cierres de operatividad',
  today,
  weekStart,
}: {
  days: string[];
  selected: string;
  onChange: (day: string) => void;
  label?: string;
  today?: string;
  weekStart?: string;
}) {
  const [month, setMonth] = useState('');
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useId();
  const live = selected === today;
  const active =
    month ||
    (!weekStart && live && days.length ? days[0] : selected).slice(0, 7);
  const calendarDays = weekStart && today ? [today, ...days] : days;
  const months = [...new Set(calendarDays.map(d => d.slice(0, 7)))];
  const weekEnd = weekStart && shiftDay(weekStart, 6);
  const nextWeek = shiftDay(selected, 7);
  const previous = weekStart
      ? days.some(d => d < weekStart)
        ? shiftDay(selected, -7)
        : undefined
      : days.find(d => d < selected),
    next =
      weekEnd && today
        ? weekEnd >= today
          ? undefined
          : nextWeek > today
            ? today
            : nextWeek
        : (days.filter(d => d > selected).at(-1) ??
          (!live ? today : undefined));
  const before = months.find(m => m < active),
    after = months.filter(m => m > active).at(-1);
  const first = new Date(active + '-01T12:00:00');
  const offset = (first.getDay() + 6) % 7;
  const length = new Date(
    first.getFullYear(),
    first.getMonth() + 1,
    0,
  ).getDate();
  const available = new Set(calendarDays);
  function close() {
    setMonth('');
    trigger.current?.focus({ preventScroll: true });
  }
  function choose(day: string) {
    close();
    if (day !== selected) onChange(day);
  }
  return (
    <div
      className={styles.picker}
      role="group"
      aria-label={label}
      onBlur={e => {
        if (!e.currentTarget.contains(e.relatedTarget)) setMonth('');
      }}
      onKeyDown={e => {
        if (e.key === 'Escape' && month) {
          e.preventDefault();
          close();
        }
      }}>
      <button
        type="button"
        aria-label={weekStart ? 'Semana anterior' : 'Cierre anterior'}
        disabled={!previous}
        onClick={() => previous && choose(previous)}>
        <ChevronLeft size={17} />
      </button>
      <button
        type="button"
        ref={trigger}
        className={styles.trigger}
        aria-haspopup="dialog"
        aria-expanded={!!month}
        aria-controls={month ? popup : undefined}
        onClick={() => setMonth(month ? '' : active)}>
        <CalendarDays size={16} aria-hidden />
        {weekStart ? (
          <b>
            {new Intl.DateTimeFormat('es-PE', {
              day: 'numeric',
              month: 'short',
              year: 'numeric',
            })
              .formatRange(
                new Date(weekStart + 'T12:00:00'),
                new Date(weekEnd + 'T12:00:00'),
              )
              .replaceAll(' de ', ' ')}
          </b>
        ) : live ? (
          <time dateTime={selected}>
            Hoy <b>{shortDate(selected)}</b>
          </time>
        ) : (
          <span>
            {available.has(selected) ? 'Cierre' : 'Sin cierre'}{' '}
            <b>{shortDate(selected)}</b>
          </span>
        )}
        <ChevronDown size={15} aria-hidden />
      </button>
      {month && (
        <div
          id={popup}
          role="dialog"
          aria-label={weekStart ? 'Elegir semana' : 'Elegir cierre'}
          className={styles.calendar}>
          <div className={styles.month}>
            <button
              type="button"
              aria-label={
                weekStart ? 'Mes anterior' : 'Mes anterior con cierres'
              }
              disabled={!before}
              onClick={() => before && setMonth(before)}>
              <ChevronLeft size={16} />
            </button>
            <strong aria-live="polite">
              {format(active + '-01', { month: 'long', year: 'numeric' })}
            </strong>
            <button
              type="button"
              aria-label={
                weekStart ? 'Mes siguiente' : 'Mes siguiente con cierres'
              }
              disabled={!after}
              onClick={() => after && setMonth(after)}>
              <ChevronRight size={16} />
            </button>
          </div>
          <div className={styles.days}>
            {weekdays.map((w, i) => (
              <small key={i} aria-hidden>
                {w}
              </small>
            ))}
            {Array.from({ length }, (_, i) => {
              const date = active + '-' + String(i + 1).padStart(2, '0');
              return (
                <button
                  type="button"
                  key={date}
                  style={i === 0 ? { gridColumnStart: offset + 1 } : undefined}
                  data-week={
                    weekStart && weekEnd && date >= weekStart && date <= weekEnd
                  }
                  disabled={!available.has(date)}
                  aria-label={shortDate(date)}
                  aria-pressed={selected === date}
                  onClick={() => choose(date)}>
                  {i + 1}
                </button>
              );
            })}
          </div>
          {weekStart && today ? (
            <button
              type="button"
              className={styles.latest}
              onClick={() => choose(today)}>
              Semana actual <b>{shortDate(today)}</b>
            </button>
          ) : (
            days.length > 0 && (
              <button
                className={styles.latest}
                type="button"
                onClick={() => choose(days[0])}>
                Último cierre <b>{shortDate(days[0])}</b>
              </button>
            )
          )}
        </div>
      )}
      <button
        type="button"
        aria-label={
          weekStart
            ? 'Semana siguiente'
            : next && next === today
              ? 'Ir a hoy'
              : 'Cierre siguiente'
        }
        disabled={!next}
        onClick={() => next && choose(next)}>
        <ChevronRight size={17} />
      </button>
    </div>
  );
}
