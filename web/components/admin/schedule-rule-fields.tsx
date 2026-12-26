'use client';

import { useId, useRef, useState } from 'react';
import {
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock3,
  X,
} from 'lucide-react';
import { limaDay } from '@/lib/checklist-period';
import type { AdminChecklistScheduleFrequency } from '@/types/admin';
import { frequency } from './checklist-review';
import picker from './closure-picker.module.css';
import s from './schedule-rule-fields.module.css';

interface RuleField<T> {
  value: T;
  onChange: (value: T) => void;
  disabled?: boolean;
}

interface RangeFields {
  start: string;
  end: string;
  onStartChange: (value: string) => void;
  onEndChange: (value: string) => void;
  disabled?: boolean;
}

const weekdays = [
  'Lunes',
  'Martes',
  'Miércoles',
  'Jueves',
  'Viernes',
  'Sábado',
  'Domingo',
];
const frequencies = Object.keys(frequency) as AdminChecklistScheduleFrequency[];
const numbers = (length: number) =>
  Array.from({ length }, (_, n) => String(n).padStart(2, '0'));
const hours = numbers(24);
const minutes = numbers(60);

const formatDay = (
  day: string,
  options: Intl.DateTimeFormatOptions = {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  },
) =>
  new Date(day + 'T12:00:00')
    .toLocaleDateString('es-PE', options)
    .replaceAll(' de ', ' ');

export function DateField({
  caption,
  allowClear = true,
  label,
  value,
  min,
  disabled,
  onChange,
}: RuleField<string> & {
  label: string;
  min?: string;
  allowClear?: boolean;
  caption?: string;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useId();
  const [month, setMonth] = useState('');
  const today = limaDay();
  const selected = value || today;
  const initial = min && selected < min ? min : selected;
  const active = month || initial.slice(0, 7);
  const firstMonth = !!min && active <= min.slice(0, 7);
  const [year, index] = active.split('-').map(Number);
  const offset = (new Date(year, index - 1, 1).getDay() + 6) % 7;
  const length = new Date(year, index, 0).getDate();
  const move = (delta: number) =>
    setMonth(
      new Date(Date.UTC(year, index - 1 + delta, 1)).toISOString().slice(0, 7),
    );
  function close() {
    setMonth('');
    trigger.current?.focus({ preventScroll: true });
  }
  function choose(date: string) {
    close();
    onChange(date);
  }
  return (
    <div className={s.date}>
      {!caption && <span>{label}</span>}
      <div
        className={picker.picker}
        onBlur={e => {
          if (!e.currentTarget.contains(e.relatedTarget)) setMonth('');
        }}
        onKeyDown={e => {
          if (month && e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            close();
          }
        }}>
        <button
          type="button"
          ref={trigger}
          className={s.dateTrigger}
          aria-label={
            label + ', ' + (value ? formatDay(value) : 'sin fecha de fin')
          }
          aria-expanded={!!month}
          aria-haspopup="dialog"
          aria-controls={month ? panel : undefined}
          disabled={disabled}
          onClick={() => setMonth(month ? '' : active)}>
          <CalendarDays size={16} aria-hidden />
          {value ? (
            <time dateTime={value}>{caption ?? formatDay(value)}</time>
          ) : (
            <span>Sin fecha de fin</span>
          )}
        </button>
        {allowClear && !!min && value && (
          <button
            disabled={disabled}
            type="button"
            aria-label="Quitar fecha de fin"
            onClick={() => choose('')}>
            <X size={15} aria-hidden />
          </button>
        )}
        {month && !disabled && (
          <div
            role="dialog"
            aria-label={label}
            id={panel}
            className={picker.calendar}>
            <div className={picker.month}>
              <button
                type="button"
                aria-label="Mes anterior"
                aria-disabled={firstMonth}
                onClick={() => {
                  if (!firstMonth) move(-1);
                }}>
                <ChevronLeft size={16} aria-hidden />
              </button>
              <strong aria-live="polite">
                {formatDay(active + '-01', { month: 'long', year: 'numeric' })}
              </strong>
              <button
                type="button"
                aria-label="Mes siguiente"
                onClick={() => move(1)}>
                <ChevronRight size={16} aria-hidden />
              </button>
            </div>
            <div className={picker.days}>
              {weekdays.map(day => (
                <small key={day} aria-hidden>
                  {day.slice(0, 1)}
                </small>
              ))}
              {Array.from({ length }, (_, i) => {
                const date = active + '-' + String(i + 1).padStart(2, '0');
                return (
                  <button
                    type="button"
                    key={date}
                    style={i ? undefined : { gridColumnStart: offset + 1 }}
                    disabled={!!min && date < min}
                    aria-label={formatDay(date)}
                    aria-pressed={value === date}
                    onClick={() => choose(date)}>
                    {i + 1}
                  </button>
                );
              })}
            </div>
            {(!min || today >= min) && (
              <button
                type="button"
                className={picker.latest}
                onClick={() => choose(today)}>
                Hoy <b>{formatDay(today)}</b>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function ScheduleDateFields({
  start,
  end,
  onStartChange,
  onEndChange,
  disabled,
}: RangeFields) {
  return (
    <div className={s.pair}>
      <DateField
        label="Vigente desde"
        value={start || limaDay()}
        onChange={onStartChange}
        disabled={disabled}
      />
      <DateField
        label="Hasta"
        value={end}
        min={start || limaDay()}
        onChange={onEndChange}
        disabled={disabled}
      />
    </div>
  );
}

export function ScheduleFrequencyField({
  value,
  onChange,
  disabled,
}: RuleField<AdminChecklistScheduleFrequency>) {
  const name = useId();
  return (
    <div className={s.field}>
      <span id={name}>Frecuencia</span>
      <div className={s.frequencies} role="radiogroup" aria-labelledby={name}>
        {frequencies.map(key => (
          <label key={key}>
            <input
              type="radio"
              name={name}
              value={key}
              checked={key === value}
              disabled={disabled}
              onChange={() => onChange(key)}
            />
            <span>{frequency[key]}</span>
          </label>
        ))}
      </div>
      <div className={s.compact}>
        <select
          aria-labelledby={name}
          value={value}
          disabled={disabled}
          onChange={e =>
            onChange(e.target.value as AdminChecklistScheduleFrequency)
          }>
          {frequencies.map(key => (
            <option key={key} value={key}>
              {frequency[key]}
            </option>
          ))}
        </select>
        <ChevronDown size={15} aria-hidden />
      </div>
    </div>
  );
}

function TimeField({
  label,
  value,
  onChange,
  disabled,
}: RuleField<string> & { label: string }) {
  const [hour, minute] = value.split(':');
  return (
    <div className={s.field} role="group" aria-label={label}>
      <span>{label}</span>
      <div className={s.time}>
        <Clock3 size={16} aria-hidden />
        <select
          required
          aria-label={label + ', hora'}
          value={hour || ''}
          disabled={disabled}
          onChange={e => onChange(e.target.value + ':' + (minute || '00'))}>
          {!hour && (
            <option value="" disabled>
              --
            </option>
          )}
          {hours.map(h => (
            <option key={h} value={h}>
              {h}
            </option>
          ))}
        </select>
        <span aria-hidden>:</span>
        <select
          required
          aria-label={label + ', minutos'}
          value={minute || ''}
          disabled={disabled}
          onChange={e => onChange((hour || '00') + ':' + e.target.value)}>
          {!minute && (
            <option value="" disabled>
              --
            </option>
          )}
          {minutes.map(m => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

export function ScheduleTimeFields({
  start,
  end,
  onStartChange,
  onEndChange,
  disabled,
}: RangeFields) {
  return (
    <div className={s.pair}>
      <TimeField
        label="Hora de inicio"
        value={start}
        onChange={onStartChange}
        disabled={disabled}
      />
      <TimeField
        label="Hora de fin"
        value={end}
        onChange={onEndChange}
        disabled={disabled}
      />
    </div>
  );
}

export function ScheduleWorkDaysField({
  value,
  onChange,
  disabled,
  inherited = !value.length,
  inheritLabel = inherited ? 'Calendario general' : 'Usar calendario general',
}: RuleField<number[]> & { inherited?: boolean; inheritLabel?: string }) {
  const name = useId();
  return (
    <div className={s.field}>
      <div className={s.legend}>
        <span id={name}>Días laborables</span>
        {!inherited ? (
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChange([])}>
            {inheritLabel}
          </button>
        ) : (
          <small>{inheritLabel}</small>
        )}
      </div>
      <div className={s.days} role="group" aria-labelledby={name}>
        {weekdays.map((label, i) => {
          const day = i + 1;
          const active = value.includes(day);
          return (
            <button
              type="button"
              key={label}
              aria-label={label}
              disabled={disabled}
              aria-pressed={active}
              onClick={() =>
                onChange(
                  active
                    ? value.filter(n => n !== day)
                    : [...value, day].sort((a, b) => a - b),
                )
              }>
              {label.slice(0, 3)}
            </button>
          );
        })}
      </div>
    </div>
  );
}
