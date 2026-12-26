'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useCallback, useMemo, useState, useRef } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ChevronDown, Search } from 'lucide-react';

import { useChecklistReport, useLimaDay } from '@/hooks/use-checklist-report';
import { getSupabaseClient } from '@/lib/supabase-browser';
import { componentLabel } from '@/lib/checklist-components';
import {
  done,
  checklistCompletion,
  total,
  summarizeChecklists,
  windowKey,
  type ChecklistSummary,
} from '@/lib/checklist-overview';
import { periodParams, readPeriod, shiftDay } from '@/lib/checklist-period';
import {
  propertyChecklistHref,
  reportAssetHref,
} from '@/lib/property-checklist-routes';
import {
  getPropertyChecklistOverview,
  type Counts,
  type ChecklistWindow,
} from '@/services/admin/checklist-compliance.service';
import { ChecklistPeriodPicker } from './checklist-period-picker';
import { Frame, Pager, frequency } from './checklist-review';
import { percent } from './property-metrics';
import review from './checklist-review.module.css';
import s from './checklist-overview.module.css';
import op from './operation-views.module.css';

const ChecklistRecalculations = dynamic(
  () => import('./checklist-recalculations'),
);

const ChecklistCompliance = dynamic(() => import('./checklist-compliance'), {
  loading: () => (
    <p className={s.empty} role="status">
      Cargando checklists…
    </p>
  ),
});

const short = new Intl.DateTimeFormat('es-PE', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const dayLabel = (iso: string) => short.format(new Date(iso.slice(0, 10)));
const n = (count: number) => count.toLocaleString('es-PE');
const ratio = (amount: number, count: number) =>
  count ? (100 * amount) / count : 0;

function Bar({ value }: { value: number }) {
  return (
    <span className={s.track} aria-hidden>
      <span style={{ width: value + '%' }} />
    </span>
  );
}

function PendingAssets({ row, back }: { row: ChecklistWindow; back: string }) {
  const params = useSearchParams();
  const restore = params.get('pendiente') === windowKey(row);
  const [query, setQuery] = useState(
    restore ? (params.get('buscar')?.slice(0, 80) ?? '') : '',
  );
  const [page, setPage] = useState(
    restore ? Number(params.get('pagina')) || 1 : 1,
  );
  const term = query.trim().toUpperCase();
  const assets = row.pending_assets.filter(
    asset => !term || asset.code?.toUpperCase().includes(term),
  );
  const current = Math.min(
    Math.max(1, Math.ceil(assets.length / 20)),
    Math.max(1, Math.floor(page)),
  );
  const position = new URLSearchParams({ pendiente: windowKey(row) });
  if (term) position.set('buscar', term);
  if (current > 1) position.set('pagina', String(current));
  const origin = back + '&' + position;
  return (
    <div className={s.assets}>
      <div className={s.assetBar}>
        <strong>
          Activos pendientes <small>{n(assets.length)}</small>
        </strong>
        <label>
          <Search size={15} aria-hidden />
          <input
            type="search"
            maxLength={80}
            aria-label="Buscar por código"
            placeholder="Buscar por código"
            value={query}
            onChange={event => {
              setQuery(event.target.value);
              setPage(1);
            }}
          />
        </label>
      </div>
      {!assets.length ? (
        <p role="status">Sin coincidencias.</p>
      ) : (
        <div className={s.codes}>
          {assets.slice((current - 1) * 20, current * 20).map(asset => (
            <Link
              key={asset.root_id}
              prefetch={false}
              href={reportAssetHref(asset.root_id, origin)}>
              {asset.code || 'Ver activo'}
            </Link>
          ))}
        </div>
      )}
      <Pager count={assets.length} page={current} go={setPage} />
    </div>
  );
}

function Pending({
  rows,
  to,
  today,
  back,
}: {
  rows: ChecklistWindow[];
  to: string;
  today: string;
  back: string;
}) {
  const params = useSearchParams();
  const [expanded, setExpanded] = useState(params.get('pendiente'));
  const [more, setMore] = useState(() =>
    rows.slice(4).some(row => windowKey(row) === expanded),
  );
  const current = to === today;
  const grouped = rows.length > 1;
  const deadline = (value: string) =>
    current && value.startsWith(today) ? 'Hoy' : dayLabel(value);
  const pending = rows.reduce((sum, row) => sum + row.pending, 0);
  return (
    <section className={s.block}>
      {current && (
        <h2>
          Pendientes en plazo{' '}
          {grouped && <small>{n(pending)} checklists</small>}
        </h2>
      )}
      <Frame>
        {!rows.length && (
          <p className={s.empty}>
            {current
              ? 'No hay checklists pendientes.'
              : 'No había checklists pendientes en ese momento.'}
          </p>
        )}
        {(more ? rows : rows.slice(0, 4)).map((row, i) => {
          const key = windowKey(row);
          const isOpen = key === expanded;
          const completed = done(row),
            count = total(row);
          return (
            <div className={s.group} key={key} data-grouped={grouped}>
              {grouped && rows[i - 1]?.deadline !== row.deadline && (
                <h3 className={s.deadline}>
                  Vencimiento{' '}
                  <span>
                    {deadline(row.deadline)} · {row.deadline.slice(11, 16)}
                  </span>
                </h3>
              )}
              <button
                type="button"
                className={s.window}
                aria-expanded={isOpen}
                onClick={() => setExpanded(isOpen ? null : key)}>
                <span className={s.name}>
                  <b>
                    {row.category}
                    {row.component && ' · ' + componentLabel(row.component)}
                  </b>
                  <small>
                    {frequency[row.frequency] ?? row.frequency}
                    {row.period_start !== row.deadline.slice(0, 10) &&
                      ' · desde el ' + dayLabel(row.period_start)}
                  </small>
                </span>
                {!grouped && (
                  <span className={s.due}>
                    {current && row.deadline.startsWith(today)
                      ? 'Vence hoy'
                      : 'Vencimiento'}
                    <small>
                      {!(current && row.deadline.startsWith(today)) &&
                        dayLabel(row.deadline) + ' · '}
                      {row.deadline.slice(11, 16)}
                    </small>
                  </span>
                )}
                <span className={s.progress}>
                  {n(completed)} de {n(count)}{' '}
                  {count === 1 ? 'realizado' : 'realizados'}
                  <Bar value={ratio(completed, count)} />
                </span>
                <span className={s.expand}>
                  {n(row.pending)}{' '}
                  {row.pending === 1 ? 'pendiente' : 'pendientes'}{' '}
                  <ChevronDown size={16} aria-hidden />
                </span>
              </button>
              {isOpen && <PendingAssets row={row} back={back} />}
            </div>
          );
        })}
        {rows.length > 4 && (
          <button
            type="button"
            className={s.toggle}
            aria-expanded={more}
            onClick={() => setMore(!more)}>
            {more ? 'Mostrar menos' : 'Mostrar ' + (rows.length - 4) + ' más'}{' '}
            <ChevronDown size={16} aria-hidden />
          </button>
        )}
      </Frame>
    </section>
  );
}

function CountColumns({ counts }: { counts: Counts }) {
  return (
    <>
      <span>
        {n(done(counts))} de {n(total(counts))}
      </span>
      <span>{n(counts.pending)}</span>
      <span>{n(counts.overdue)}</span>
    </>
  );
}

function Categories({ data }: { data: ChecklistSummary }) {
  return (
    <div className={s.breakdown}>
      <div className={s.columns}>
        <span>Categoría</span>
        <span>Realizados</span>
        <span>Pendientes</span>
        <span>Vencidos</span>
      </div>
      {data.categories.map(group => (
        <details key={group.name} className={s.category}>
          <summary className={s.columns}>
            <span>
              <ChevronDown size={15} aria-hidden />
              {group.name}
            </span>
            <CountColumns counts={group.counts} />
          </summary>
          {[...group.children.values()].map(child => (
            <div key={child.name} className={s.columns}>
              <span>{child.name}</span>
              <CountColumns counts={child.counts} />
            </div>
          ))}
        </details>
      ))}
    </div>
  );
}

function SummaryRing({
  data,
  filter,
  onFilter,
}: {
  data: ChecklistSummary;
  filter: string;
  onFilter: (status: string) => void;
}) {
  const { all } = data;
  const count = total(all);
  const segments = [
    {
      status: 'on_time',
      label: all.late ? 'A tiempo' : 'Realizados',
      value: all.on_time,
      color: '#5cdbb1',
    },
    ...(all.late
      ? [
          {
            status: 'late',
            label: 'Fuera de plazo',
            value: all.late,
            color: '#8abdfa',
          },
        ]
      : []),
    {
      status: 'pending',
      label: 'Pendientes',
      value: all.pending,
      color: '#ffbc57',
    },
    {
      status: 'overdue',
      label: 'Vencidos',
      value: all.overdue,
      color: '#ff7674',
    },
  ];
  let offset = 0;
  const gradient = segments
    .map(({ value, color }) => {
      const start = offset;
      offset += value;
      return (
        color + ' ' + ratio(start, count) + '% ' + ratio(offset, count) + '%'
      );
    })
    .join(',');
  return (
    <div className={op.stats + ' ' + s.stats}>
      <div
        className={op.ring}
        style={{ background: 'conic-gradient(' + gradient + ')' }}>
        <div>
          <b>{percent(checklistCompletion(all))}</b>
          <span>
            {n(done(all))} de {n(count)}
          </span>
        </div>
      </div>
      <div
        className={op.filters}
        role="group"
        aria-label="Estado de los checklists">
        {segments.map(({ status, label, value, color }) => (
          <button
            key={status}
            type="button"
            disabled={!value && filter !== status}
            aria-pressed={filter === status}
            onClick={() => onFilter(filter === status ? '' : status)}>
            <i aria-hidden style={{ background: color }} />
            <span>{label}</span>
            <strong>{n(value)}</strong>
          </button>
        ))}
      </div>
    </div>
  );
}

function ResultsPanel({
  propertyId,
  data,
  showAssets,
  select,
}: {
  propertyId: string;
  data: ChecklistSummary;
  showAssets: boolean;
  select: (assets: boolean, status?: string) => void;
}) {
  const { all, closed } = data;
  const finished = total(closed);
  const open = total(all) - finished;
  return (
    <div className={s.results}>
      <div className={s.panelHeader}>
        <h2>Detalle</h2>
        <div
          className={s.modes}
          role="group"
          aria-label="Detalle del cumplimiento">
          <button
            type="button"
            aria-pressed={!showAssets}
            onClick={() => select(false)}>
            Por categoría
          </button>
          <button
            type="button"
            aria-pressed={showAssets}
            onClick={() => select(true)}>
            Por activo
          </button>
        </div>
      </div>
      {showAssets ? (
        <ChecklistCompliance propertyId={propertyId} />
      ) : (
        <>
          {finished > 0 && open > 0 && (
            <div className={s.split}>
              <div>
                <span>Plazos cerrados</span>
                <strong>
                  {n(closed.on_time)} de {n(finished)} a tiempo
                </strong>
              </div>
              <div>
                <span>Plazos abiertos</span>
                <strong>
                  {n(done(all) - done(closed))} de {n(open)} realizados
                </strong>
              </div>
            </div>
          )}
          <Frame>
            <Categories data={data} />
          </Frame>
        </>
      )}
    </div>
  );
}

function OverviewContent({
  propertyId,
  today,
  to,
  back,
  showAssets,
  data,
  select,
}: {
  propertyId: string;
  today: string;
  to: string;
  back: string;
  showAssets: boolean;
  data: ChecklistSummary;
  select: (assets: boolean, status?: string) => void;
}) {
  const params = useSearchParams();
  const current = to === today;
  const filter = showAssets ? (params.get('result') ?? '') : '';
  const details = useRef<HTMLDivElement>(null);
  const pending = (
    <Pending rows={data.pending} today={today} to={to} back={back} />
  );
  const results = (
    <div ref={details} className={s.detailHost}>
      <ResultsPanel
        data={data}
        select={select}
        propertyId={propertyId}
        showAssets={showAssets}
      />
    </div>
  );
  const [expanded, setExpanded] = useState(() => !!params.get('pendiente'));
  function filterBy(status: string) {
    select(!!status, status);
    if (
      status &&
      details.current &&
      details.current.getBoundingClientRect().top > window.innerHeight - 230
    ) {
      details.current.scrollIntoView({ block: 'start' });
    }
  }
  return (
    <>
      <div className={op.base + ' ' + s.dashboard}>
        <SummaryRing data={data} filter={filter} onFilter={filterBy} />
        <div className={op.work + ' ' + s.content}>
          {current && data.pending.length > 0 && !showAssets && pending}
          {results}
        </div>
      </div>
      {!current && !!data.pending.length && (
        <Frame>
          <button
            type="button"
            className={s.archive}
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}>
            <span>Pendientes al cierre</span>
            <strong>{n(data.all.pending)}</strong>
            <ChevronDown aria-hidden size={16} />
          </button>
          {expanded && pending}
        </Frame>
      )}
    </>
  );
}

function useOverview(
  propertyId: string,
  from: string,
  to: string,
  live: boolean,
) {
  const request = useCallback(
    (signal: AbortSignal) =>
      getPropertyChecklistOverview(
        getSupabaseClient(),
        propertyId,
        from,
        to,
        signal,
      ),
    [propertyId, from, to],
  );
  return useChecklistReport(request, live || 'global');
}

export default function ChecklistOverview({
  propertyId,
  showAssets,
}: {
  propertyId: string;
  showAssets: boolean;
}) {
  const router = useRouter();
  const params = useSearchParams();
  const today = useLimaDay();
  const period = readPeriod(new URLSearchParams(params.toString()), today);
  const { from, to } = period;
  const { state, refresh } = useOverview(propertyId, from, to, to === today);
  const rows = state?.report?.groups;
  const data = useMemo(() => (rows ? summarizeChecklists(rows) : null), [rows]);
  const historyParams: Record<string, string> = {};
  for (const key of ['desde', 'hasta', 'fila', 'pagCierres']) {
    const value = params.get(key);
    if (value) historyParams[key] = value;
  }
  const periodQuery = { ...historyParams, ...periodParams(period, today) };
  const back = propertyChecklistHref(propertyId, 'resumen', periodQuery);
  function changeDay(day: string) {
    const { desde, hasta } = historyParams;
    const hasRange = desde && hasta;
    const query: Record<string, string> = hasRange ? { ...historyParams } : {};
    if (day !== today) {
      query.range = 'day';
      query.cutoff = day;
      // Keep the original history selection when browsing beyond its range.
      if (!hasRange || (day >= desde && day <= hasta)) query.fila = day;
      if (!hasRange && day < shiftDay(today, -30)) query.hasta = day;
    }
    router.replace(propertyChecklistHref(propertyId, 'resumen', query), {
      scroll: false,
    });
  }
  return (
    <section className={review.view} aria-label="Resumen de checklists">
      <ChecklistPeriodPicker
        propertyId={propertyId}
        period={period}
        today={today}
        change={changeDay}
      />
      {state?.error && (
        <div className={s.error} role="alert">
          {data
            ? 'No se pudo actualizar el resumen.'
            : 'No se pudo cargar el resumen.'}
          <button type="button" onClick={refresh}>
            Reintentar
          </button>
        </div>
      )}
      {!data ? (
        !state?.error && (
          <div className={s.empty} role="status">
            Cargando resumen…
          </div>
        )
      ) : !total(data.all) ? (
        <Frame>
          <p className={review.empty}>
            {from === to && to < today
              ? 'No hay un cierre de cumplimiento para esta fecha.'
              : 'No hay checklists programados en este período.'}
          </p>
        </Frame>
      ) : (
        <OverviewContent
          key={back}
          propertyId={propertyId}
          today={today}
          to={to}
          back={back}
          showAssets={showAssets}
          data={data}
          select={(assets, status) => {
            router.replace(
              propertyChecklistHref(
                propertyId,
                assets ? 'cumplimiento' : 'resumen',
                {
                  ...periodQuery,
                  ...(assets && status ? { result: status } : {}),
                },
              ),
              { scroll: false },
            );
          }}
        />
      )}
      {(state?.report?.revision ?? 0) > 1 && (
        <ChecklistRecalculations
          key={to + '-' + state?.report?.revision}
          propertyId={propertyId}
          day={to}
          returnTo={propertyChecklistHref(
            propertyId,
            showAssets ? 'cumplimiento' : 'resumen',
            { ...periodQuery, ...Object.fromEntries(params.entries()) },
          )}
        />
      )}
    </section>
  );
}
