'use client';

import { useId, useState, type ReactNode } from 'react';
import { formatDate } from '@/utils/date';
import styles from './report-period-controls.module.css';

interface ReportPeriodControlsProps {
  from: string;
  to: string;
  onRange: (from: string, to: string) => void;
  shortcuts?: ReactNode;
  shortcutsLabel?: string;
  min?: string;
  max?: string;
  maxDays?: number;
  action?: (draft: boolean) => ReactNode;
}

/** Discard the draft when navigation changes the applied dates. */
export function ReportPeriodControls(props: ReportPeriodControlsProps) {
  return <PeriodForm key={props.from + '/' + props.to} {...props} />;
}

function PeriodForm({
  from,
  to,
  onRange,
  shortcuts,
  shortcutsLabel,
  min,
  max,
  maxDays,
  action,
}: ReportPeriodControlsProps) {
  const errorId = useId();
  const [start, setStart] = useState(from);
  const [end, setEnd] = useState(to);
  const custom = start !== from || end !== to;
  const complete = start.length === 10 && end.length === 10;
  let error = '';
  if (complete) {
    if (start > end) {
      error = 'La fecha inicial debe ser anterior o igual a la final.';
    } else if (min && start < min) {
      error = 'El período debe comenzar el ' + formatDate(min) + ' o después.';
    } else if (max && end > max) {
      error = 'El período debe terminar el ' + formatDate(max) + ' o antes.';
    } else if (
      maxDays !== undefined &&
      Date.parse(end) - Date.parse(start) >= maxDays * 86400000
    ) {
      error = 'El período no puede superar los ' + maxDays + ' días.';
    }
  }
  const canApply = custom && complete && !error;

  return (
    <div className={styles.period}>
      <form
        className={styles.controls}
        onSubmit={event => {
          event.preventDefault();
          if (canApply) onRange(start, end);
        }}>
        {shortcuts && (
          <div
            className={styles.shortcuts}
            role="group"
            aria-label={shortcutsLabel}
            data-editing={custom}
            onClickCapture={event => {
              // The active shortcut may leave the URL and both props unchanged.
              if (
                event.target instanceof Element &&
                event.target.closest('button:enabled')
              ) {
                setStart(from);
                setEnd(to);
              }
            }}>
            {shortcuts}
          </div>
        )}
        <label>
          Desde
          <span
            className={styles.date}
            data-date={start ? formatDate(start) : undefined}>
            <input
              type="date"
              required
              min={min}
              max={max}
              aria-describedby={error ? errorId : undefined}
              value={start}
              onChange={event => setStart(event.target.value)}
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
              min={min}
              max={max}
              aria-describedby={error ? errorId : undefined}
              value={end}
              onChange={event => setEnd(event.target.value)}
            />
          </span>
        </label>
        <button className={styles.apply} type="submit" disabled={!canApply}>
          Aplicar
        </button>
        {action?.(custom)}
      </form>
      {error && (
        <p role="alert" id={errorId} className="mt-2 text-sm text-red-800">
          {error}
        </p>
      )}
    </div>
  );
}
