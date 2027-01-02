'use client';

import { LoadingPanel } from '@/components/ui/request-status';
import { ChecklistScope, useChecklistScope } from './checklist-scope';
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
  total,
  summarizeChecklists,
  windowKey,
  type ChecklistSummary,
} from '@/lib/checklist-overview';
import { periodParams, readPeriod, shiftDay } from '@/lib/checklist-period';
import {
  propertyChecklistHref,
  reportTargetHref,
} from '@/lib/property-checklist-routes';
import {
  getPropertyChecklistOverview,
  type ChecklistWindow,
} from '@/services/admin/checklist-compliance.service';
import { VrfComplianceRows } from './vrf-compliance';
import { ChecklistPeriodPicker } from './checklist-period-picker';
import { Frame, Pager, frequency } from './checklist-review';
import { CountColumns, SummaryRing } from './checklist-summary';
import review from './checklist-review.module.css';
import s from './checklist-overview.module.css';
import op from './operation-views.module.css';

const ChecklistRecalculations = dynamic(
  () => import('./checklist-recalculations'),
);

const ChecklistCompliance = dynamic(() => import('./checklist-compliance'), {
  loading: () => (
    <LoadingPanel>Cargando checklists…</LoadingPanel>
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

function PendingAssets({
  row,
  back,
  propertyId,
}: {
  row: ChecklistWindow;
  back: string;
  propertyId: string;
}) {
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
          {row.vrf_systems?.length
            ? 'Sistemas pendientes'
            : 'Activos pendientes'}{' '}
          <small>{n(assets.length)}</small>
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
          {assets.slice((current - 1) * 20, current * 20).map(asset => {
            const href = reportTargetHref(asset, propertyId, origin);
            return href ? (
              <Link key={asset.root_id} prefetch={false} href={href}>
                {asset.code || 'Ver activo'}
              </Link>
            ) : (
              <span key={asset.root_id}>{asset.code}</span>
            );
          })}
        </div>
      )}
      <Pager count={assets.length} page={current} go={setPage} />
    </div>
  );
}

function Pending({
  propertyId,
  rows,
  to,
  today,
  back,
}: {
  propertyId: string;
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
              {isOpen && (
                <PendingAssets propertyId={propertyId} row={row} back={back} />
              )}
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

const dates = new Intl.DateTimeFormat('es-PE', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
function windowLabel(row: ChecklistWindow) {
  const start = new Date(row.period_start),
    end = new Date(row.deadline.slice(0, 10));
  return [
    row.component && componentLabel(row.component),
    frequency[row.frequency] ?? row.frequency,
    start <= end ? dates.formatRange(start, end) : dates.format(start),
  ]
    .filter(Boolean)
    .join(' · ');
}

function Categories({
  data,
  multipleDays,
  propertyId,
}: {
  data: ChecklistSummary;
  multipleDays: boolean;
  propertyId: string;
}) {
  const params = useSearchParams();
  const focus = Number(params.get('sistema'));
  const origin = '/admin/inmuebles/' + propertyId + '?' + params.toString();
  return (
    <div className={s.breakdown}>
      <div className={s.columns}>
        <span>Categoría</span>
        <span>Realizados</span>
        <span>Pendientes</span>
        <span>Vencidos</span>
      </div>
      {data.categories.map(group => (
        <details
          key={group.name}
          className={s.category}
          open={
            focus &&
            [...group.children.values()].some(child =>
              child.systems?.some(v => v.num === focus),
            )
              ? true
              : undefined
          }>
          <summary className={s.columns}>
            <span>
              <ChevronDown size={15} aria-hidden />
              {group.name}
            </span>
            <CountColumns counts={group.counts} />
          </summary>
          {[...group.children.values()].map(child =>
            child.systems?.length ? (
              <details
                className={s.systemDetail}
                key={child.name}
                open={
                  child.systems.some(v => v.num === focus) ||
                  group.children.size === 1
                    ? true
                    : undefined
                }>
                <summary className={s.columns}>
                  <span>
                    <ChevronDown size={14} aria-hidden />
                    {child.name}
                  </span>
                  <CountColumns counts={child.counts} />
                </summary>
                <VrfComplianceRows
                  rows={child.systems}
                  site={propertyId}
                  focus={focus}
                  origin={origin}
                />
              </details>
            ) : multipleDays && child.windows && child.windows.length > 1 ? (
              <details className={s.systemDetail} key={child.name}>
                <summary className={s.columns}>
                  <span>
                    <ChevronDown size={14} aria-hidden />
                    {child.name}
                  </span>
                  <CountColumns counts={child.counts} />
                </summary>
                <div className={s.periodRows}>
                  {child.windows
                    .slice()
                    .reverse()
                    .map(row => (
                      <div key={windowKey(row)} className={s.columns}>
                        <span>{windowLabel(row)}</span>
                        <CountColumns counts={row} />
                      </div>
                    ))}
                </div>
              </details>
            ) : (
              <div key={child.name} className={s.columns}>
                <span className={s.windowName}>
                  {child.name}
                  {multipleDays && child.windows?.[0] && (
                    <small>{windowLabel(child.windows[0])}</small>
                  )}
                </span>
                <CountColumns counts={child.counts} />
              </div>
            ),
          )}
        </details>
      ))}
    </div>
  );
}

function ResultsPanel({
  propertyId,
  multipleDays,
  data,
  showAssets,
  select,
}: {
  propertyId: string;
  data: ChecklistSummary;
  multipleDays: boolean;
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
            {data.categories.some(c =>
              [...c.children.values()].some(t => t.systems?.length),
            )
              ? 'Por registro'
              : 'Por activo'}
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
            <Categories
              propertyId={propertyId}
              data={data}
              multipleDays={multipleDays}
            />
          </Frame>
        </>
      )}
    </div>
  );
}

function OverviewContent({
  propertyId,
  from,
  today,
  to,
  back,
  showAssets,
  data,
  select,
}: {
  propertyId: string;
  from: string;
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
    <Pending
      propertyId={propertyId}
      rows={data.pending}
      today={today}
      to={to}
      back={back}
    />
  );
  const results = (
    <div ref={details} className={s.detailHost}>
      <ResultsPanel
        multipleDays={from !== to}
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
        <SummaryRing all={data.all} filter={filter} onFilter={filterBy} />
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
  const { specialty, assetType } = useChecklistScope();
  const request = useCallback(
    (signal: AbortSignal) =>
      getPropertyChecklistOverview(
        getSupabaseClient(),
        propertyId,
        from,
        to,
        signal,
        specialty,
        assetType,
      ),
    [propertyId, from, to, specialty, assetType],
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
  const { state, refresh, previousReport } = useOverview(
    propertyId,
    from,
    to,
    to === today,
  );
  const rows = state?.report?.groups;
  const data = useMemo(() => (rows ? summarizeChecklists(rows) : null), [rows]);
  const historyParams: Record<string, string> = {};
  for (const key of [
    'desde',
    'hasta',
    'fila',
    'pagCierres',
    'especialidadCierre',
    'tipoCierre',
  ]) {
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
        onRange={({ range, from, cutoff }) => {
          const next: Record<string, string> = { ...historyParams };
          if (range !== 'day') next.range = range;
          if (from) next.from = from;
          if (cutoff) next.cutoff = cutoff;
          router.replace(
            propertyChecklistHref(
              propertyId,
              showAssets ? 'cumplimiento' : 'resumen',
              next,
            ),
            { scroll: false },
          );
        }}
      />
      {(state?.report?.scope ?? previousReport?.scope) && (
        <ChecklistScope
          catalog={
            state?.report?.scope?.catalog ??
            previousReport?.scope?.catalog ??
            []
          }
        />
      )}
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
          <LoadingPanel variant="chart">Cargando resumen…</LoadingPanel>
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
          from={from}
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
          versions={state?.report?.scope?.days[0]?.versions}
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
