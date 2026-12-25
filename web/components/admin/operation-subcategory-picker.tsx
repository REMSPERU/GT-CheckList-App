'use client';

import { useId, useRef, useState } from 'react';
import { Check, ChevronDown, X } from 'lucide-react';
import styles from './operation-views.module.css';

interface Option {
  key: string;
  category: string;
  name: string;
  count: number;
}

const normalize = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();

export function SubcategoryPicker({
  options,
  value,
  onChange,
}: {
  options: Option[];
  value: string;
  onChange: (key: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const [above, setAbove] = useState(false);
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const selected = options.find(o => o.key === value);
  const term = normalize(query);
  const filtered = options
    .filter(
      o =>
        (o.count > 0 || o.key === value) &&
        normalize(o.category + ' ' + o.name).includes(term),
    )
    .sort(
      (a, b) =>
        a.category.localeCompare(b.category, 'es') ||
        a.name.localeCompare(b.name, 'es'),
    );
  if (!term)
    filtered.unshift({
      name: 'Todas las subcategorías',
      category: '',
      key: '',
      count: options.reduce((n, o) => n + o.count, 0),
    });
  const active = Math.min(index, filtered.length - 1);
  function show() {
    const rect = input.current?.getBoundingClientRect();
    setAbove(
      !!rect && window.innerHeight - rect.bottom < 310 && rect.top > 380,
    );
    setOpen(true);
    highlight(
      Math.max(
        0,
        filtered.findIndex(o => o.key === value),
      ),
    );
  }
  function highlight(i: number) {
    setIndex(i);
    requestAnimationFrame(() =>
      document
        .getElementById(listId + '-' + i)
        ?.scrollIntoView({ block: 'nearest' }),
    );
  }
  function close() {
    setQuery('');
    setOpen(false);
  }
  function select(key: string) {
    close();
    onChange(key);
    input.current?.focus({ preventScroll: true });
  }
  return (
    <div
      className={styles.picker}
      data-open={open}
      data-above={above}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) close();
      }}>
      <input
        ref={input}
        type="text"
        role="combobox"
        autoComplete="off"
        aria-label="Subcategoría de activos"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-autocomplete="list"
        aria-activedescendant={
          open && active >= 0 ? listId + '-' + active : undefined
        }
        placeholder={open ? 'Buscar subcategoría…' : 'Todas las subcategorías'}
        value={open ? query : (selected?.name ?? '')}
        onClick={() => {
          if (!open) show();
        }}
        onChange={e => {
          if (!open) show();
          setQuery(e.target.value);
          highlight(0);
        }}
        onKeyDown={e => {
          if (e.key === 'Escape') {
            close();
            return;
          }
          if (
            e.key === 'Enter' ||
            e.key === 'ArrowDown' ||
            e.key === 'ArrowUp'
          ) {
            e.preventDefault();
            if (!open) {
              show();
              return;
            }
            if (!filtered.length) return;
            if (e.key === 'Enter') select(filtered[active].key);
            else
              highlight(
                (active + (e.key === 'ArrowDown' ? 1 : -1) + filtered.length) %
                  filtered.length,
              );
          }
        }}
      />
      {value && !open ? (
        <button
          type="button"
          aria-label="Quitar subcategoría"
          onClick={() => select('')}>
          <X size={16} />
        </button>
      ) : (
        <button
          type="button"
          aria-label={open ? 'Cerrar subcategorías' : 'Mostrar subcategorías'}
          tabIndex={-1}
          onMouseDown={e => e.preventDefault()}
          onClick={() => {
            input.current?.focus({ preventScroll: true });
            if (open) close();
            else show();
          }}>
          <ChevronDown size={16} />
        </button>
      )}
      {open && (
        <div
          className={styles.options}
          id={listId}
          role="listbox"
          aria-label="Subcategorías"
          onMouseDown={e => e.preventDefault()}>
          {filtered.map((o, i) => (
            <div key={o.key} role="presentation">
              {o.category && filtered[i - 1]?.category !== o.category && (
                <div className={styles.groupTitle} aria-hidden>
                  {o.category}
                </div>
              )}
              <div
                role="option"
                id={listId + '-' + i}
                aria-selected={value === o.key}
                aria-label={[o.category, o.name, o.count]
                  .filter(v => v !== '')
                  .join(' · ')}
                data-active={active === i}
                onClick={() => select(o.key)}
                onMouseMove={() => setIndex(i)}>
                <span>{o.name}</span>
                {value === o.key && <Check size={14} aria-hidden />}
                <small>{o.count}</small>
              </div>
            </div>
          ))}
          {!filtered.length && <div role="status">Sin coincidencias</div>}
        </div>
      )}
    </div>
  );
}
