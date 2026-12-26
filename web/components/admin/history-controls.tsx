'use client';

import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { percent } from './property-metrics';
import styles from './operation-history.module.css';

interface DailyResult {
  day: string;
  percent: number | null;
}

const comparisonDate = new Intl.DateTimeFormat('es-PE', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

export function RangeChange({
  first,
  last,
}: {
  first: DailyResult;
  last: DailyResult;
}) {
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

export function HistoryPager({
  count,
  page,
  size,
  go,
  label = 'cierres',
}: {
  label?: string;
  count: number;
  page: number;
  size: number;
  go: (index: number) => void;
}) {
  if (count <= size) return null;
  const total = Math.ceil(count / size);
  const pages = Array.from({ length: total }, (_, i) => i).filter(
    i =>
      i === 0 ||
      i === total - 1 ||
      Math.abs(i - page) <= 1 ||
      (page === 0 && i === 2) ||
      (page === total - 1 && i === total - 3),
  );
  return (
    <div className={styles.pager}>
      <span aria-live="polite">
        {page * size + 1}–{Math.min((page + 1) * size, count)} de {count}{' '}
        {label}
      </span>
      <nav aria-label={'Páginas de ' + label}>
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
  );
}
