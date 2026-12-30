'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import s from './checklist-review.module.css';

export const frequency: Record<string, string> = {
  DIARIA: 'Diaria',
  INTERDIARIA: 'Interdiaria',
  SEMANAL: 'Semanal',
  QUINCENAL: 'Quincenal',
  MENSUAL: 'Mensual',
};
export const calendar = new Intl.DateTimeFormat('es-PE', {
  timeZone: 'America/Lima',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});
export function SearchBox({
  value,
  onChange,
  placeholder,
  live = false,
}: {
  value: string;
  onChange: (text: string) => void;
  placeholder: string;
  live?: boolean;
}) {
  const timer = useRef<number | undefined>(undefined);
  const latest = useRef(onChange);
  useEffect(() => {
    latest.current = onChange;
  }, [onChange]);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <form
      className={s.search}
      role="search"
      onSubmit={event => {
        event.preventDefault();
        window.clearTimeout(timer.current);
        onChange(
          String(new FormData(event.currentTarget).get('query') ?? '').trim(),
        );
      }}>
      <button type="submit" aria-label="Buscar">
        <Search size={16} />
      </button>
      <input
        key={live ? 'live' : value}
        aria-label={placeholder}
        placeholder={placeholder}
        name="query"
        type="search"
        maxLength={80}
        defaultValue={value}
        onChange={event => {
          const next = event.target.value.trim();
          window.clearTimeout(timer.current);
          if (!next && value) onChange('');
          else if (live && next !== value) {
            timer.current = window.setTimeout(() => latest.current(next), 300);
          }
        }}
      />
    </form>
  );
}
export function Pager({
  size = 20,
  page,
  count,
  go,
}: {
  page: number;
  count: number;
  size?: number;
  go: (n: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(count / size));
  if (pages === 1 && page === 1) return null;
  return (
    <footer className={s.pager}>
      <span>
        {page > pages
          ? 'Sin resultados'
          : (page - 1) * size +
            1 +
            '–' +
            Math.min(count, page * size) +
            ' de ' +
            count}
      </span>
      <button
        type="button"
        aria-label="Página anterior"
        onClick={() => go(page - 1)}
        disabled={page <= 1}>
        <ChevronLeft size={16} />
      </button>
      {page} de {pages}
      <button
        type="button"
        aria-label="Página siguiente"
        onClick={() => go(page + 1)}
        disabled={page >= pages}>
        <ChevronRight size={16} />
      </button>
    </footer>
  );
}
export function Frame({ children }: { children: ReactNode }) {
  return <div className={s.sheet}>{children}</div>;
}
