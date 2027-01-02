'use client';
import { LoadingPanel } from '@/components/ui/request-status';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { parseOrder } from '@/lib/response-order';
import { ResponseOrder } from './response-order';
import { RepeatReview } from './repeat-review';
import { Camera, X } from 'lucide-react';
import { useChecklistReport, useLimaDay } from '@/hooks/use-checklist-report';
import { useAdminSession } from '@/hooks/auth/use-admin-session';
import { validDay } from '@/lib/checklist-period';
import { propertyChecklistHref } from '@/lib/property-checklist-routes';
import { getSupabaseClient } from '@/lib/supabase-browser';
import {
  listPropertyResponses,
  type ResponseFilter,
} from '@/services/admin/checklist.service';
import type { AdminPropertyRow } from '@/types/admin';
import { Frame, SearchBox } from './checklist-review';
import { HistoryPager } from './history-controls';
import { FilterPicker } from './operation-subcategory-picker';
import { ResponseCalendar } from './response-calendar';
import { ResponseTimeline, HourSelection } from './response-timeline';
import { ResponseEvidencePreview } from './response-evidence-preview';
import s from './checklist-review.module.css';
import r from './property-responses.module.css';

const states = [
  ['normal', 'Operativos'],
  ['noted', 'Operativos con observaciones'],
  ['down', 'Inoperativos'],
  ['reserve', 'Stand by'],
  ['none', 'Sin evaluación'],
] as const;

function responseDate(value: string | null, today: string) {
  return value && validDay(value) && value <= today ? value : '';
}

function uuid(value: string | null) {
  return value && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value)
    ? value
    : '';
}

export function PropertyChecklists({
  property,
  page,
}: {
  property: AdminPropertyRow;
  page: number;
}) {
  const { user } = useAdminSession();
  const location = !!user?.is_active && user.role === 'SUPERADMIN';
  const params = useSearchParams();

  const today = useLimaDay();
  const search = (params.get('buscar') ?? '').slice(0, 80).trim();
  const filter = params.get('filtro');

  // Old links used "observed" for all observations, including inoperative assets.
  const status: ResponseFilter =
    filter === 'observed'
      ? filter
      : (states.find(([key]) => key === filter)?.[0] ?? 'all');
  const technician = uuid(params.get('tecnico'));
  const photos = params.get('fotos') === '1' || filter === 'photos';
  const picked = responseDate(params.get('dia'), today);
  const start = responseDate(params.get('desde'), today);
  const end = responseDate(params.get('hasta'), today);
  const validRange = start && end && start <= end;

  const from = validRange ? start : '';
  const to = validRange ? end : '';
  const order = parseOrder(params.get('orden'));
  const equipmentType = uuid(params.get('tipo'));
  const category = uuid(params.get('categoria'));
  const anchor =
    responseDate(params.get('fechaVista'), today) ||
    responseDate(params.get('actividad'), today) ||
    (!start ? end : '');
  const day =
    picked && (!from || (from <= picked && picked <= to))
      ? picked
      : from === to
        ? from
        : '';
  const value = params.get('horaRegistro');
  const hour =
    day && value && /^(?:[01]?\d|2[0-3])$/.test(value) ? Number(value) : null;

  const returnId = uuid(params.get('respuesta'));
  const [open, setOpen] = useState(returnId);
  const list = useRef<HTMLDivElement>(null);
  const request = useCallback(
    (signal: AbortSignal) =>
      listPropertyResponses(
        getSupabaseClient(),
        {
          propertyId: property.id,
          page,
          search,
          technician,
          category,
          order,
          equipmentType,
          day,
          hour,
          from,
          to,
          status,
          photos,
        },
        location,
        signal,
      ).then(result => ({ ...result, selection: { day, hour, anchor, page } })),
    [
      anchor,
      property.id,
      page,
      search,
      technician,
      category,
      order,
      equipmentType,
      day,
      hour,
      from,
      to,
      status,
      photos,
      location,
    ],
  );
  const { state, previousReport, refresh } = useChecklistReport(
    request,
    !(day || to) || (day || to) === today ? true : 'global',
  );

  const data = state?.report ?? previousReport;
  const waiting = !state && !!data;
  const restored = useRef('');
  useEffect(() => {
    if (
      !returnId ||
      restored.current === returnId ||
      !state?.report?.items.some(item => item.id === returnId)
    )
      return;
    const frame = requestAnimationFrame(() => {
      restored.current = returnId;
      list.current?.scrollIntoView({
        block: 'start',
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
          ? 'instant'
          : 'smooth',
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [returnId, state]);
  const active = !!(
    search ||
    technician ||
    from ||
    day ||
    category ||
    equipmentType ||
    photos ||
    status !== 'all'
  );

  const applied = {
    ...(order ? { orden: order } : {}),
    ...(equipmentType ? { tipo: equipmentType } : {}),
    ...(category ? { categoria: category } : {}),
    ...(day ? { dia: day } : {}),
    ...(hour !== null ? { horaRegistro: String(hour) } : {}),
    ...(!day && anchor ? { fechaVista: anchor } : {}),
    ...(status !== 'all' ? { filtro: status } : {}),
    ...(photos ? { fotos: '1' } : {}),
    ...(search ? { buscar: search } : {}),
    ...(technician ? { tecnico: technician } : {}),
    ...(from ? { desde: from, hasta: to } : {}),
  };
  const returnTo = propertyChecklistHref(property.id, 'historial', {
    ...applied,
    ...(page > 1 ? { checklistPage: String(page) } : {}),
  });

  function update(values: Record<string, string>) {
    const next = Object.fromEntries(
      Object.entries({ ...applied, ...values }).filter(([, v]) => v),
    );
    const href = propertyChecklistHref(property.id, 'historial', next);
    window.history.replaceState(null, '', href);
  }
  function setPeriod(desde: string, hasta: string) {
    update({
      desde,
      hasta,
      dia: '',
      horaRegistro: '',
      fechaVista: '',
    });
  }
  function selectDay(date: string) {
    update({
      dia: date,
      horaRegistro: '',
      fechaVista: date ? '' : day,
      ...(from && (from === to || (date && (date < from || date > to)))
        ? { desde: '', hasta: '' }
        : {}),
    });
  }
  function selectHour(selected: number | null) {
    update({ horaRegistro: selected === null ? '' : String(selected) });
  }
  function go(index: number) {
    list.current?.scrollIntoView({ block: 'start' });
    update({ checklistPage: String(index + 1) });
  }

  const statusOptions: { key: ResponseFilter; name: string; count?: number }[] =
    states
      .filter(([key]) => data?.counts[key] || key === status)
      .map(([key, name]) => ({
        key,
        name,
        count: data?.counts[key] ?? 0,
      }));
  if (status === 'observed') {
    statusOptions.push({ key: status, name: 'Con observaciones' });
  }
  return (
    <section className={s.view} aria-label="Historial de respuestas">
      <div className={r.toolbar}>
        <SearchBox
          live
          value={search}
          placeholder="Buscar por código o tipo de activo"
          onChange={buscar => update({ buscar })}
        />
        <FilterPicker
          label="Categoría"
          noun="categoría"
          allLabel="Todas las categorías"
          value={category}
          className={r.picker}
          options={(data?.categories ?? []).map(({ id, name }) => ({
            key: id,
            name,
          }))}
          onChange={categoria => update({ categoria, tipo: '' })}
        />
        <FilterPicker
          label="Técnico"
          noun="técnico"
          allLabel="Todos los técnicos"
          value={technician}
          className={r.picker}
          options={(data?.technicians ?? []).map(({ id, name }) => ({
            key: id,
            name,
          }))}
          onChange={tecnico => update({ tecnico })}
        />
        <ResponseCalendar
          days={data?.calendarDays ?? []}
          day={day}
          from={from}
          to={to}
          today={today}
          onDay={selectDay}
          onPeriod={setPeriod}
        />
      </div>
      {data ? (
        <ResponseTimeline
          data={data}
          day={data.selection.day}
          hour={data.selection.hour}
          anchor={data.selection.anchor}
          selectDay={selectDay}
          selectHour={selectHour}
        />
      ) : (
        !state && <div className={r.loading} aria-hidden />
      )}
      {state?.report && (
        <RepeatReview
          key={returnTo}
          rows={state.report.repeats ?? []}
          property={property.id}
          back={returnTo}
        />
      )}
      {state?.error && (
        <p role="alert" className={r.failure}>
          No se pudieron {data ? 'actualizar' : 'cargar'} las respuestas.
          <button type="button" onClick={refresh}>
            Reintentar
          </button>
        </p>
      )}
      <div
        ref={list}
        className={r.list + (!state && !data ? ' ' + r.busy : '')}
        aria-busy={!state}>
        <Frame>
          <div className={r.inboxHeader}>
            <div className={r.caption}>
              <h3>Respuestas</h3>
              {data && data.selection.hour !== null && (
                <HourSelection
                  hour={data.selection.hour}
                  clear={() => selectHour(null)}
                />
              )}
            </div>
            <div className={r.controls}>
              <FilterPicker
                label="Tipo de activo"
                noun="tipo de activo"
                allLabel="Todos los tipos"
                value={equipmentType}
                className={r.picker}
                options={(data?.equipmentTypes ?? []).map(({ id, name }) => ({
                  key: id,
                  name,
                }))}
                onChange={tipo => update({ tipo })}
              />
              <FilterPicker
                className={r.picker}
                label="Estado de la respuesta"
                noun="estado"
                allLabel="Todos los estados"
                value={status === 'all' ? '' : status}
                options={statusOptions}
                onChange={filtro => update({ filtro })}
              />
              {(photos ||
                (data &&
                  data.photoCount > 0 &&
                  data.photoCount < data.total)) && (
                <button
                  type="button"
                  className={r.photos}
                  aria-pressed={photos}
                  onClick={() => update({ fotos: photos ? '' : '1' })}>
                  <Camera size={15} aria-hidden /> Con fotos{' '}
                  {photos && <X size={14} aria-hidden />}
                </button>
              )}
              <ResponseOrder
                value={order}
                onChange={orden => update({ orden })}
              />
            </div>
          </div>
          <div className={r.results} inert={waiting}>
            {!data && !state?.error && (
              <LoadingPanel>Cargando respuestas…</LoadingPanel>
            )}
            {data && !data.items.length && (
              <div className={s.empty}>
                {page > 1
                  ? 'No hay más respuestas.'
                  : active
                    ? 'No hay respuestas para estos filtros.'
                    : 'Aún no hay respuestas.'}
                {page > 1 && (
                  <button
                    type="button"
                    className={r.reset}
                    onClick={() => update({})}>
                    Primera página
                  </button>
                )}
              </div>
            )}
            {data && data.items.length > 0 && (
              <>
                <ResponseEvidencePreview
                  sameDay={!!data.selection.day}
                  byScore={!!order && order !== 'oldest'}
                  items={data.items}
                  propertyId={property.id}
                  location={location}
                  returnTo={returnTo}
                  open={open}
                  onSelect={setOpen}
                />
                <HistoryPager
                  page={data.selection.page - 1}
                  size={20}
                  count={data.total}
                  label="respuestas"
                  go={go}
                />
              </>
            )}
          </div>
        </Frame>
      </div>
    </section>
  );
}
