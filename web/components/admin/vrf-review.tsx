'use client';
import { propertyChecklistResponseHref } from '@/lib/property-checklist-routes';
import css from './vrf-review.module.css';
import { unitLabel } from '@/app/admin/equipos/sistemas/identity';
import { useState } from 'react';
import { ChevronRight, ArrowUpRight } from 'lucide-react';
export type VrfEntry = {
  submitted: string;
  score: number;
  units: {
    id: string;
    code: string;
    current_code?: string;
    status: string;
    percent: number;
    out?: boolean;
    principal?: boolean;
    omitted?: number;
    ordinal?: number;
    asset?: string;
    bad: number;
  }[];
};

export function VrfResult({
  entry,
  site,
  expanded = false,
  focus,
  title,
}: {
  entry: VrfEntry;
  site: string;
  expanded?: boolean;
  focus?: { id: string; code: string };
  title?: string;
}) {
  const outside = entry.units.filter(u => u.out).length;
  const inside = entry.units.filter(u => u.out === false).length;
  const stamp = new Date(entry.submitted).toLocaleString('es-PE', {
    timeZone: 'America/Lima',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
  return (
    <details open={expanded} className={css.result}>
      <summary className={css.header}>
        <ChevronRight
          size={16}
          className="transition-transform group-open:rotate-90"
        />
        <span className="flex-1">
          <b>{title || stamp}</b>
          <span className="block text-xs text-slate-500">
            {title && stamp + ' · '}
            {outside || inside
              ? [
                  outside +
                    ' ' +
                    (outside === 1 ? 'condensador' : 'condensadores'),
                  inside + ' ' + (inside === 1 ? 'evaporador' : 'evaporadores'),
                ].join(' · ')
              : entry.units.length + ' unidades'}
          </span>
        </span>
        <strong className="text-lg text-emerald-800">{entry.score} %</strong>
      </summary>
      <VrfUnits entry={entry} site={site} focus={focus} />
    </details>
  );
}
export function VrfUnits({
  entry,
  site,
  focus,
  origin,
}: {
  entry: VrfEntry;
  site: string;
  focus?: { id: string; code: string };
  origin?: string;
}) {
  const [attention, setAttention] = useState(false);
  const issues = entry.units.filter(
    u => u.bad > 0 || u.status === 'inoperativo',
  );
  const rows = attention && issues.length ? issues : entry.units;
  const focused =
    focus &&
    rows.find(u => (u.asset ? u.asset === focus.id : u.code === focus.code));
  const shown = focused ? [focused, ...rows.filter(u => u !== focused)] : rows;
  const omitted = entry.units.find(u => u.principal)?.omitted ?? 0;
  const principalDown = entry.units.some(
    u => u.principal && u.status === 'inoperativo',
  );
  return (
    <div className={origin ? css.result : undefined}>
      <div className={css.tools}>
        <span>Unidades</span>
        {issues.length > 0 && (
          <div>
            <button
              aria-pressed={!attention}
              onClick={() => setAttention(false)}>
              Todas · {entry.units.length}
            </button>
            <button aria-pressed={attention} onClick={() => setAttention(true)}>
              Por revisar · {issues.length}
            </button>
          </div>
        )}
      </div>
      {principalDown && (
        <p className="px-4 py-2 text-sm text-amber-900 bg-amber-50">
          Condensador inoperativo · Sistema al 0 %.
          {omitted > 0 &&
            ` Se omitió la revisión de ${omitted} ${omitted === 1 ? 'evaporador' : 'evaporadores'}.`}
        </p>
      )}
      <div className={css.rows} data-compact={!!origin || undefined}>
        {shown.map(u => (
          <a
            key={u.id}
            data-focused={u === focused}
            className={css.row}
            href={
              origin
                ? propertyChecklistResponseHref(site, u.id, origin)
                : '/admin/inmuebles/' + site + '/checklists/' + u.id
            }>
            <span className="flex-1 font-semibold">
              {u.current_code || u.code}
              <span className="block text-xs font-normal text-slate-500">
                {unitLabel(u)}
                {u.current_code && ' · Al registrar ' + u.code}
              </span>
            </span>
            <span
              className={
                u.status === 'inoperativo'
                  ? 'text-red-700'
                  : u.bad
                    ? 'text-amber-800'
                    : 'text-slate-600'
              }>
              {u.status === 'stand_by'
                ? 'Stand by'
                : u.status === 'inoperativo'
                  ? 'Inoperativo'
                  : u.bad
                    ? 'Con observaciones'
                    : 'Operativo'}
            </span>
            <b className="w-16 text-right tabular-nums">{u.percent} %</b>
            <ArrowUpRight size={14} />
          </a>
        ))}
      </div>
    </div>
  );
}
