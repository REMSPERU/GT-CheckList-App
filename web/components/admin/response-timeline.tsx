'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { calendar } from './checklist-review';
import s from './response-timeline.module.css';

export interface TimelineData {
  days: { day: string; count: number }[];
  hours: { hour: number; count: number }[];
  firstAt: string | null;
  lastAt: string | null;
  technicianCount: number;
  total: number;
}
interface TimelineProps {
  data: TimelineData;
  day: string;
  hour: number | null;
  anchor: string;
  selectDay: (day: string) => void;
  selectHour: (hour: number | null) => void;
}

const number = (n: number) => n.toLocaleString('es-PE');
const dateOf = (day: string) => new Date(day + 'T12:00:00-05:00');
const shortDate = new Intl.DateTimeFormat('es-PE', {
  timeZone: 'America/Lima',
  day: 'numeric',
  month: 'short',
});
const time = new Intl.DateTimeFormat('es-PE', {
  timeZone: 'America/Lima',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const interval = (hour: number) => String(hour).padStart(2, '0');
const range = (hour: number) =>
  interval(hour) + ':00 – ' + interval(hour) + ':59';
const responses = (n: number) =>
  number(n) + (n === 1 ? ' respuesta' : ' respuestas');

function Summary({
  data,
  day,
  hour,
}: Pick<TimelineProps, 'data' | 'day' | 'hour'>) {
  const { days, firstAt, lastAt, total, technicianCount } = data;
  return (
    <div className={s.summary} aria-live="polite">
      <div>
        <strong>{number(total)}</strong>{' '}
        {total === 1 ? 'respuesta' : 'respuestas'}
      </div>
      {day && firstAt && lastAt ? (
        <dl>
          <div>
            <dt>{total === 1 ? 'Registro' : 'Primer registro'}</dt>
            <dd>{time.format(new Date(firstAt))}</dd>
          </div>
          {total > 1 && (
            <div>
              <dt>Último registro</dt>
              <dd>{time.format(new Date(lastAt))}</dd>
            </div>
          )}
        </dl>
      ) : (
        <div className={s.context}>
          {day ? (
            <span>{hour === null ? 'Día completo' : range(hour)}</span>
          ) : (
            <span>
              {days.length === 1
                ? '1 día con actividad'
                : number(days.length) + ' días con actividad'}
            </span>
          )}
          {technicianCount > 0 && (
            <span>
              {technicianCount === 1
                ? '1 técnico'
                : number(technicianCount) + ' técnicos'}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

function DayChart({
  days,
  anchor,
  selectDay,
}: {
  days: TimelineData['days'];
  anchor: string;
  selectDay: TimelineProps['selectDay'];
}) {
  const host = useRef<HTMLDivElement>(null);
  const [capacity, setCapacity] = useState(12);
  const [target, setTarget] = useState(anchor);
  useLayoutEffect(() => {
    if (!host.current) return;
    const resize = (width: number) =>
      setCapacity(Math.min(12, Math.max(4, Math.floor(width / 52))));
    resize(host.current.clientWidth - 40);
    const observer = new ResizeObserver(([entry]) =>
      resize(entry.contentRect.width),
    );
    observer.observe(host.current);
    return () => observer.disconnect();
  }, []);
  const selected = days.findIndex(d => d.day === target);
  const offset =
    selected < 0 ? 0 : Math.floor((days.length - 1 - selected) / capacity);
  const end = days.length - offset * capacity;
  const start = Math.max(0, end - capacity);
  const visible = days.slice(start, end);
  const max = visible.reduce((m, d) => Math.max(m, d.count), 1);
  const year = visible[0]?.day.slice(0, 4);
  const lastYear = visible.at(-1)?.day.slice(0, 4);
  return (
    <div
      className={s.plot}
      ref={host}
      role="group"
      aria-label="Respuestas por día">
      <div className={s.title}>
        <h3>Actividad por día</h3>
        <div className={s.navigation}>
          <small>{year === lastYear ? year : year + ' – ' + lastYear}</small>
          {days.length > capacity && (
            <>
              <button
                type="button"
                aria-label="Fechas anteriores"
                disabled={!start}
                onClick={() => setTarget(days[start - 1].day)}>
                <ChevronLeft size={16} />
              </button>
              <button
                type="button"
                aria-label="Fechas siguientes"
                disabled={end === days.length}
                onClick={() => setTarget(days[end].day)}>
                <ChevronRight size={16} />
              </button>
            </>
          )}
        </div>
      </div>
      <div className={s.bars}>
        {visible.map(({ day, count }) => {
          const date = dateOf(day);
          const text = calendar.format(date) + ', ' + responses(count);
          return (
            <button
              type="button"
              key={day}
              title={text + ' · Ver por hora'}
              aria-label={text + ' · Ver por hora'}
              onClick={() => selectDay(day)}>
              <span>
                <b>{number(count)}</b>
                <i style={{ height: Math.max(3, (48 * count) / max) }} />
              </span>
              <time dateTime={day}>
                {shortDate.format(date).replace('.', '').toLowerCase()}
              </time>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function HourChart({ day, hour, data, selectDay, selectHour }: TimelineProps) {
  const { days, hours } = data;
  const counts = new Map(hours.map(d => [d.hour, d.count]));
  const max = hours.reduce((m, d) => Math.max(m, d.count), 1);
  const activeHours = hours.map(d => d.hour);
  if (hour !== null) activeHours.push(hour);
  const first = activeHours.length ? Math.min(...activeHours) : 0;
  const last = activeHours.length ? Math.max(...activeHours) : 0;
  // A continuous axis shows gaps between shifts. Keep a short shift readable as well.
  const length = Math.max(6, last - first + 1);
  const start = Math.min(
    24 - length,
    Math.max(0, first - Math.floor((length - (last - first + 1)) / 2)),
  );
  const previous = days.findLast(d => d.day < day);
  const next = days.find(d => d.day > day);
  const strip = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = strip.current;
    const current = root?.querySelector<HTMLButtonElement>(
      '[aria-pressed=true]',
    );
    if (!root || !current) return;
    root.scrollLeft =
      current.offsetLeft - (root.clientWidth - current.offsetWidth) / 2;
  }, [day, hour]);
  return (
    <div className={s.plot} role="group" aria-label="Respuestas por hora">
      <div className={s.title}>
        <button
          type="button"
          onClick={() => selectDay('')}
          className={s.back}
          aria-label="Volver a los días">
          <ArrowLeft size={15} /> Días
        </button>
        <h3>
          <time dateTime={day}>
            <span className={s.fullDate}>{calendar.format(dateOf(day))}</span>
            <span className={s.shortDate}>
              {shortDate.format(dateOf(day))} {day.slice(0, 4)}
            </span>
          </time>
        </h3>
        <div className={s.navigation}>
          <button
            type="button"
            aria-label="Día anterior con respuestas"
            disabled={!previous}
            onClick={() => previous && selectDay(previous.day)}>
            <ChevronLeft size={16} />
          </button>
          <button
            type="button"
            aria-label="Día siguiente con respuestas"
            disabled={!next}
            onClick={() => next && selectDay(next.day)}>
            <ChevronRight size={16} />
          </button>
        </div>
      </div>
      {hours.length ? (
        <div className={s.bars + ' ' + s.hourly} key={day} ref={strip}>
          {Array.from({ length }, (_, i) => {
            const h = start + i;
            const count = counts.get(h) ?? 0;
            const text = range(h) + ', ' + responses(count);
            return (
              <button
                type="button"
                key={h}
                title={text}
                aria-label={text}
                disabled={!count && h !== hour}
                aria-pressed={h === hour}
                onClick={() => selectHour(h === hour ? null : h)}>
                <span>
                  {!!count && <b>{number(count)}</b>}
                  <i
                    style={{
                      height: count ? Math.max(3, (48 * count) / max) : 2,
                    }}
                  />
                </span>
                <time dateTime={interval(h) + ':00'}>
                  {interval(h)}
                  <span className={s.fullDate}>:00</span>
                  <span className={s.shortDate}>h</span>
                </time>
              </button>
            );
          })}
        </div>
      ) : (
        <div className={s.empty}>Sin registros para este día</div>
      )}
    </div>
  );
}

export function ResponseTimeline(props: TimelineProps) {
  if (!props.day && !props.data.days.length) return null;
  return (
    <section className={s.timeline} aria-label="Actividad de respuestas">
      <Summary {...props} />
      {props.day ? (
        <HourChart {...props} />
      ) : (
        <DayChart
          key={props.anchor}
          days={props.data.days}
          anchor={props.anchor}
          selectDay={props.selectDay}
        />
      )}
    </section>
  );
}

export function HourSelection({
  hour,
  clear,
}: {
  hour: number;
  clear: () => void;
}) {
  return (
    <button
      type="button"
      aria-label="Ver todo el día"
      className={s.hourFilter}
      onClick={clear}>
      {range(hour)} <X size={14} />
    </button>
  );
}
