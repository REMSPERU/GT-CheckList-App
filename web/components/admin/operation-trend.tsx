'use client';

import { useId, useEffect, useRef, useState } from 'react';
import { formatDate } from '@/utils/date';
import { percent } from './property-metrics';
import styles from './operation-history.module.css';

interface Entry {
  day: string;
  percent: number | null;
}
const WEEK_MS = 7 * 86_400_000;
const label = new Intl.DateTimeFormat('es-PE', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});

export function OperationTrend({
  days,
  onSelect,
}: {
  days: Entry[];
  onSelect: (day: string) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const gradient = useId();
  const [width, setWidth] = useState(760);
  const [cursor, setCursor] = useState(0);
  const [hover, setHover] = useState<string>();
  const hasDays = days.length > 0;
  useEffect(() => {
    const node = root.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) =>
      setWidth(Math.max(220, Math.round(entry.contentRect.width))),
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasDays]);
  const scored = days.flatMap(row =>
    row.percent == null ? [] : [{ day: row.day, value: row.percent }],
  );
  if (!scored.length)
    return <p className={styles.empty}>Sin evaluaciones en este rango.</p>;
  const last = scored.length - 1;
  const values = scored.map(s => s.value);
  const min = Math.min(...values),
    max = Math.max(...values);
  const step = [1, 2, 5, 10, 20, 25].find(n => max - min <= n * 4) ?? 25;
  const high = Math.min(
    100,
    Math.max(4 * step, Math.ceil(max / step) * step + step),
  );
  const low = Math.max(
    0,
    Math.min(high - step * 4, Math.floor(min / step) * step - step),
  );
  const top = 24,
    bottom = 194,
    left = width < 500 ? 53 : 68,
    right = width - 37;
  // Do not imply a continuous trend between readings a week or more apart.
  const segments: (typeof scored)[] = [];
  for (const point of scored) {
    const segment = segments.at(-1);
    const previous = segment?.at(-1);
    if (
      segment &&
      previous &&
      Date.parse(point.day) - Date.parse(previous.day) < WEEK_MS
    )
      segment.push(point);
    else segments.push([point]);
  }
  // Keep breaks visible even when hundreds of readings share a narrow chart.
  const gaps = segments.length - 1;
  const gap = gaps ? Math.min(18, (right - left) / (4 * gaps)) : 0;
  const spacing = (right - left - gaps * gap) / Math.max(1, last);
  const y = (v: number) => bottom - ((v - low) / (high - low)) * (bottom - top);
  let index = 0;
  const runs = segments.map((segment, run) =>
    segment.map((s, i) => ({
      ...s,
      x: last === 0 ? (left + right) / 2 : left + index++ * spacing + run * gap,
      y: y(s.value),
      edge: i === 0 || i === segment.length - 1,
    })),
  );
  const dots = runs.flat();
  // Space the date labels evenly, keeping both ends and every daily reading.
  const intervals = Math.min(
    last,
    Math.max(1, Math.floor((right - left - gaps * gap) / 84)),
  );
  const labels = Array.from(
    { length: intervals + 1 },
    (_, i) => dots[intervals ? Math.round((i * last) / intervals) : 0],
  );
  const lowest = dots.find(v => v.value === min),
    highest = dots.find(v => v.value === max);
  const focused = dots.find(d => d.day === hover);
  const sparse = spacing > 77;
  const ticks = Array.from(
    { length: Math.round((high - low) / step) + 1 },
    (_, i) => low + i * step,
  );
  return (
    <div
      ref={root}
      className={styles.chart}
      onPointerLeave={() => setHover(undefined)}>
      <svg
        width="100%"
        height="234"
        viewBox={'0 0 ' + width + ' 234'}
        aria-hidden>
        <defs>
          <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
            <stop stopColor="#20a986" stopOpacity=".2" />
            <stop offset="1" stopColor="#20a986" stopOpacity=".015" />
          </linearGradient>
        </defs>
        {ticks.map(v => (
          <g key={v}>
            <line
              x1={left - 7}
              x2={right + 10}
              y1={y(v)}
              y2={y(v)}
              stroke="#dae6e6"
              strokeDasharray={v === low ? undefined : '3 4'}
            />
            <text x={left - 16} y={y(v) + 4} textAnchor="end">
              {v} %
            </text>
          </g>
        ))}
        {labels.map(d => (
          <text key={d.day} x={d.x} y={222} textAnchor="middle">
            {label.format(Date.parse(d.day))}
          </text>
        ))}
        {runs.map(run => {
          if (run.length === 1) return null;
          const path = 'M' + run.map(d => d.x + ',' + d.y).join(' L');
          return (
            <g key={run[0].day}>
              <path
                d={path + ' V' + bottom + ' H' + run[0].x + ' Z'}
                fill={'url(#' + gradient + ')'}
              />
              <path
                d={path}
                fill="none"
                stroke="#048065"
                strokeWidth="3"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            </g>
          );
        })}
        {focused && (
          <line
            x1={focused.x}
            x2={focused.x}
            y1={top}
            y2={bottom}
            stroke="#548980"
            strokeDasharray="3 3"
          />
        )}
        {dots.map(d => (
          <g key={d.day}>
            {(spacing > 14 ||
              d.day === hover ||
              d === lowest ||
              d === highest ||
              d.edge) && (
              <circle
                cx={d.x}
                cy={d.y}
                r={sparse || d.day === hover ? 5 : 3}
                fill="#00785e"
                stroke="white"
                strokeWidth={1.8}
              />
            )}
            {sparse && !focused && (
              <text
                className={styles.value}
                x={d.x}
                y={d.y - 12}
                textAnchor="middle">
                {percent(d.value)}
              </text>
            )}
          </g>
        ))}
      </svg>
      {dots.map((d, i) => {
        const before = dots[i - 1],
          after = dots[i + 1];
        const a = before ? Math.max(d.x - 24, (before.x + d.x) / 2) : d.x - 24;
        const b = after ? Math.min(d.x + 24, (after.x + d.x) / 2) : d.x + 24;
        return (
          <button
            key={d.day}
            type="button"
            aria-label={
              'Abrir cierre del ' + formatDate(d.day) + ', ' + percent(d.value)
            }
            tabIndex={i === Math.min(cursor, dots.length - 1) ? 0 : -1}
            onKeyDown={event => {
              const next =
                event.key === 'ArrowRight'
                  ? i + 1
                  : event.key === 'ArrowLeft'
                    ? i - 1
                    : event.key === 'Home'
                      ? 0
                      : event.key === 'End'
                        ? dots.length - 1
                        : null;
              if (next === null) return;
              event.preventDefault();
              root.current?.querySelectorAll('button')[next]?.focus();
            }}
            style={{ left: a, width: b - a }}
            onClick={() => onSelect(d.day)}
            onFocus={() => {
              setCursor(i);
              setHover(d.day);
            }}
            onBlur={() => setHover(undefined)}
            onPointerEnter={() => setHover(d.day)}
            onPointerLeave={() => setHover(undefined)}
          />
        );
      })}
      {focused && (
        <div
          className={styles.tip}
          style={{
            left: Math.max(65, Math.min(width - 65, focused.x)),
            top: focused.y > 85 ? focused.y - 76 : focused.y + 13,
          }}>
          {formatDate(focused.day)}
          <strong>{percent(focused.value)}</strong>
        </div>
      )}
    </div>
  );
}
