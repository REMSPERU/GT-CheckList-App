'use client';

import { normalizeSearchText as normalize } from '@/utils/search';
import { useId, useRef, useState, useLayoutEffect } from 'react';
import { Check, ChevronDown, X } from 'lucide-react';
import styles from './filter-picker.module.css';

interface Option {
  key: string;
  category?: string;
  selectedLabel?: string;
  name: string;
  count?: number;
}

export interface PickerProps {
  options: Option[];
  value: string;
  onChange: (key: string) => void;
}

export function FilterPicker({
  options,
  value,
  onChange,
  label,
  allLabel,
  noun,
  className,
  grouped = false,
  required = false,
  searchable = true,
  allowCustom = false,
  showArrow = false,
  emptyLabel = 'Sin coincidencias',
  maxLength,
  disabled = false,
  clearable = !required,
  mandatory = required,
}: PickerProps & {
  label: string;
  allLabel: string;
  noun: string;
  className?: string;
  grouped?: boolean;
  required?: boolean;
  searchable?: boolean;
  allowCustom?: boolean;
  showArrow?: boolean;
  emptyLabel?: string;
  maxLength?: number;
  disabled?: boolean;
  clearable?: boolean;
  mandatory?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const menuRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const selected = options.find(o => o.key === value);
  const term = normalize(query);
  const filtered = options.filter(
    o =>
      (!grouped || (o.count ?? 0) > 0 || o.key === value) &&
      normalize((o.category ?? '') + ' ' + o.name).includes(term),
  );
  if (allowCustom && term && !filtered.some(o => normalize(o.name) === term))
    filtered.push({ key: query.trim(), name: 'Usar «' + query.trim() + '»' });
  if (grouped)
    filtered.sort(
      (a, b) =>
        (a.category ?? '').localeCompare(b.category ?? '', 'es') ||
        a.name.localeCompare(b.name, 'es'),
    );
  if (!term && !required && !allowCustom)
    filtered.unshift({
      name: allLabel,
      category: '',
      key: '',
      count: options.some(o => o.count !== undefined)
        ? options.reduce((n, o) => n + (o.count ?? 0), 0)
        : undefined,
    });
  const active = Math.min(index, filtered.length - 1);
  // Dentro de un diálogo el menú también necesita escapar del área desplazable.
  useLayoutEffect(() => {
    const menu = menuRef.current,
      field = input.current?.parentElement;
    if (!open || !menu || !field || !menu.showPopover) return;
    const position = () => {
      const rect = field.getBoundingClientRect();
      const below = window.innerHeight - rect.bottom - 16;
      const head =
        field
          .closest('dialog')
          ?.querySelector('header')
          ?.getBoundingClientRect().bottom ?? 0;
      const above = rect.top - 16 - (head && rect.top - head > 180 ? head : 0);
      const up = below < Math.min(300, menu.scrollHeight + 2) && above > below;
      const width = Math.min(
        Math.max(searchable ? 264 : 192, rect.width),
        window.innerWidth - 24,
      );
      Object.assign(menu.style, {
        position: 'fixed',
        margin: '0',
        width: width + 'px',
        right: 'auto',
        left:
          Math.max(12, Math.min(rect.left, window.innerWidth - width - 12)) +
          'px',
        top: up ? 'auto' : rect.bottom + 6 + 'px',
        bottom: up ? window.innerHeight - rect.top + 6 + 'px' : 'auto',
        maxHeight: Math.min(328, Math.max(84, up ? above : below)) + 'px',
      });
    };
    menu.showPopover();
    position();
    function reposition(e: Event) {
      if (e.target !== menu) position();
    }
    window.addEventListener('resize', position);
    window.addEventListener('scroll', reposition, true);
    return () => {
      window.removeEventListener('resize', position);
      window.removeEventListener('scroll', reposition, true);
      if (menu.isConnected) menu.hidePopover();
    };
  }, [open, searchable]);
  function show() {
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
    requestAnimationFrame(() => {
      const option = document.getElementById(listId + '-' + i);
      const menu = option?.closest('[role=listbox]');
      if (!option || !menu) return;
      const row = option.getBoundingClientRect();
      const box = menu.getBoundingClientRect();
      if (row.top < box.top) menu.scrollTop -= box.top - row.top;
      else if (row.bottom > box.bottom)
        menu.scrollTop += row.bottom - box.bottom;
    });
  }
  function close() {
    setQuery('');
    setOpen(false);
  }
  function select(key: string) {
    close();
    onChange(!required && !grouped && key === value ? '' : key);
    input.current?.focus({ preventScroll: true });
  }
  return (
    <div
      className={[styles.picker, className].filter(Boolean).join(' ')}
      data-picker=""
      data-disabled={disabled}
      data-selected={!!value}
      data-open={open}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          if (allowCustom && term)
            onChange(
              filtered.find(o => normalize(o.name) === term)?.key ??
                query.trim(),
            );
          close();
        }
      }}>
      <input
        ref={input}
        maxLength={maxLength}
        disabled={disabled}
        aria-required={mandatory || undefined}
        readOnly={!searchable && !(mandatory && !value)}
        inputMode={!searchable ? 'none' : undefined}
        required={!searchable && mandatory}
        onBeforeInput={event => {
          if (!searchable) event.preventDefault();
        }}
        spellCheck={false}
        type="text"
        role="combobox"
        autoComplete="off"
        aria-label={label}
        title={open ? undefined : (selected?.name ?? allLabel)}
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-autocomplete={searchable ? 'list' : 'none'}
        aria-activedescendant={
          open && active >= 0 ? listId + '-' + active : undefined
        }
        placeholder={
          open
            ? allowCustom
              ? 'Buscar o escribir…'
              : 'Buscar ' + noun + '…'
            : allLabel
        }
        value={
          open && searchable
            ? query
            : (selected?.selectedLabel ??
              selected?.name ??
              (value ? 'Sin identificar' : ''))
        }
        onClick={() => {
          if (!open) show();
          else if (!searchable) close();
        }}
        onChange={e => {
          if (!searchable) return;
          if (!open) show();
          setQuery(e.target.value);
          highlight(0);
        }}
        onKeyDown={e => {
          if (
            searchable &&
            !open &&
            value &&
            e.key.length === 1 &&
            !e.ctrlKey &&
            !e.metaKey &&
            !e.altKey &&
            !e.nativeEvent.isComposing
          ) {
            e.preventDefault();
            show();
            setQuery(e.key);
            highlight(0);
            return;
          }
          if (open && !searchable && (e.key === 'Home' || e.key === 'End')) {
            e.preventDefault();
            highlight(e.key === 'Home' ? 0 : Math.max(0, filtered.length - 1));
            return;
          }
          if (e.key === 'Escape' && open) {
            e.preventDefault();
            e.stopPropagation();
            close();
            return;
          }
          if (
            (!searchable && e.key === ' ') ||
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
            if (e.key === 'Enter' || e.key === ' ')
              select(filtered[active].key);
            else
              highlight(
                (active + (e.key === 'ArrowDown' ? 1 : -1) + filtered.length) %
                  filtered.length,
              );
          }
        }}
      />
      {value && !open && clearable && (
        <button
          disabled={disabled}
          type="button"
          aria-label={'Quitar ' + noun}
          onClick={() => select('')}>
          <X size={16} />
        </button>
      )}
      {(showArrow || !value || open || !clearable) && (
        <button
          disabled={disabled}
          type="button"
          aria-label={
            (open ? 'Cerrar ' : 'Mostrar ') + (grouped ? 'subcategorías' : noun)
          }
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
          ref={menuRef}
          popover="manual"
          className={styles.options}
          id={listId}
          role="listbox"
          aria-label={grouped ? 'Subcategorías' : label}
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
                  .filter(v => v !== '' && v !== undefined)
                  .join(' · ')}
                data-active={active === i}
                onClick={event => {
                  // Evita que el label del formulario vuelva a abrir el menú.
                  event.preventDefault();
                  select(o.key);
                }}
                onMouseMove={() => setIndex(i)}>
                <span>{o.name}</span>
                {o.count !== undefined && <small>{o.count}</small>}
                {value === o.key && (
                  <Check size={15} strokeWidth={2.25} aria-hidden />
                )}
              </div>
            </div>
          ))}
          {!filtered.length && <div role="status">{emptyLabel}</div>}
        </div>
      )}
    </div>
  );
}
