'use client';
import { LoadingPanel } from '@/components/ui/request-status';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus, Search, X } from 'lucide-react';
import { getSupabaseClient } from '@/lib/supabase-browser';
import { useInspectionDates, weekOf } from '@/hooks/admin/use-inspection-dates';
import { useSearchParams } from 'next/navigation';
import { shiftDay } from '@/lib/checklist-period';
import {
  propertyChecklistHref,
  propertyChecklistResponseHref,
} from '@/lib/property-checklist-routes';
import type { ChecklistAsset } from '@/lib/checklist-components';
import type { AdminEquipmentTypeRow } from '@/types/admin';
import { getAssignments, inspectionTechnicians } from './inspection-data';
import { DateField } from './schedule-rule-fields';
import { FilterPicker } from './operation-subcategory-picker';
import {
  InspectionViews,
  type Inspection,
  type Person,
  type Draft,
} from './inspection-views';
import s from './inspection-workspace.module.css';

type Source = Awaited<ReturnType<typeof load>>;
type Target = { key: string; name: string; category: string };
const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
function displayName(
  person: {
    first_name: string | null;
    last_name: string | null;
    email: string;
  } | null,
) {
  return (
    [person?.first_name, person?.last_name].filter(Boolean).join(' ') ||
    person?.email ||
    'Sin técnico'
  );
}

async function load(propertyId: string) {
  const [team, first] = await Promise.all([
    inspectionTechnicians(propertyId),
    getAssignments(propertyId, 0, 500),
  ]);
  const rows = first.slice();
  while (rows.length && rows.length % 500 === 0) {
    const next = await getAssignments(propertyId, rows.length, 500);
    rows.push(...next);
    if (next.length < 500) break;
  }
  return {
    rows,
    team: team.map(person => ({ key: person.id, name: displayName(person) })),
  };
}

function InspectionForm({
  busy,
  error,
  draft,
  targets,
  team,
  today,
  add,
  cancel,
}: {
  busy: boolean;
  error: string;
  draft: Draft;
  targets: Target[];
  team: Person[];
  today: string;
  add: (row: Inspection) => void;
  cancel: () => void;
}) {
  const [assetId, setAsset] = useState(draft.row?.asset.key ?? '');
  const [technician, setTechnician] = useState(draft.technician ?? '');
  const [start, setStart] = useState(draft.start ?? today);
  const [end, setEnd] = useState(draft.row?.end ?? start);
  const [reason, setReason] = useState(draft.row?.reason ?? '');
  const asset = targets.find(t => t.key === assetId);
  const person = team.find(t => t.key === technician);
  const valid =
    asset &&
    person &&
    reason.trim() &&
    (start >= today || start === draft.row?.start) &&
    end >= today &&
    end >= start &&
    !busy;
  return (
    <form
      className={s.form}
      onSubmit={e => {
        e.preventDefault();
        if (valid && asset && person)
          add({
            id: draft.row?.id ?? crypto.randomUUID(),
            asset,
            person,
            reason: reason.trim(),
            start,
            end,

            done: false,
          });
      }}>
      <header>
        <h2>{draft.row ? 'Editar inspección' : 'Nueva inspección'}</h2>
        <button
          type="button"
          aria-label="Cerrar formulario"
          disabled={busy}
          onClick={cancel}>
          <X size={18} />
        </button>
      </header>
      <div className={s.fields}>
        <div>
          <span>Activo</span>
          <FilterPicker
            required
            className={s.picker}
            label="Activo"
            noun="activo"
            allLabel="Buscar por código o tipo"
            options={targets}
            value={assetId}
            onChange={setAsset}
          />
        </div>
        <div>
          <span>Técnico</span>
          <FilterPicker
            required
            className={s.picker}
            label="Técnico"
            noun="técnico"
            allLabel={
              team.length ? 'Seleccionar técnico' : 'Sin técnicos disponibles'
            }
            disabled={!team.length}
            options={team}
            value={technician}
            onChange={setTechnician}
          />
        </div>
        <label>
          Motivo de la inspección
          <textarea
            value={reason}
            onChange={e => setReason(e.target.value)}
            maxLength={500}
            required
            rows={3}
            placeholder="¿Qué debe revisar el técnico?"
          />
        </label>
        <aside>
          <DateField
            label="Desde"
            value={start}
            allowClear={false}
            min={draft.row && draft.row.start < today ? draft.row.start : today}
            onChange={v => {
              setStart(v);
              if (end < v) setEnd(v);
            }}
          />
          <DateField
            key={start}
            label="Hasta"
            value={end}
            allowClear={false}
            min={start < today ? today : start}
            onChange={setEnd}
          />
        </aside>
      </div>
      <footer>
        <span role="status">
          {error || (end < today ? 'Elige una fecha de fin vigente.' : '')}
        </span>
        <button type="button" disabled={busy} onClick={cancel}>
          Cancelar
        </button>
        <button type="submit" className={s.primary} disabled={!valid}>
          {busy
            ? 'Guardando…'
            : draft.row
              ? 'Guardar cambios'
              : 'Crear inspección'}
        </button>
      </footer>
    </form>
  );
}

export default function ExtraordinaryChecklists({
  propertyId,
  assets,
  types,
  global = false,
}: {
  global?: boolean;
  propertyId: string;
  assets: ChecklistAsset[];
  types: AdminEquipmentTypeRow[];
}) {
  const workspace = useRef<HTMLElement>(null);
  const origin = useRef<HTMLElement | null>(null);
  const params = useSearchParams();
  const { today, monday, sunday, day, changeWeek, setDay } =
    useInspectionDates(global);
  const dateLabel = (d: string, year = false) =>
    new Date(d + 'T12:00:00')
      .toLocaleDateString('es-PE', {
        day: 'numeric',
        month: 'short',
        ...(year ? { year: 'numeric' } : {}),
      })
      .replaceAll(' de ', ' ');
  const [data, setData] = useState<Source | null>();
  const [attempt, retry] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState<Draft | null>(() =>
    global && params.get('nueva') === '1'
      ? { start: day >= today ? day : monday > today ? monday : today }
      : null,
  );
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [member, setMember] = useState('');
  const [selected, setSelected] = useState(() =>
    global ? (params.get('inspeccion') ?? '') : '',
  );
  useEffect(() => {
    let live = true;
    load(propertyId)
      .then(r => {
        if (live) setData(r);
      })
      .catch(() => {
        if (live) setData(null);
      });
    return () => {
      live = false;
    };
  }, [propertyId, attempt]);
  const targets = useMemo(() => {
    const names = new Map(types.map(t => [t.id, t.nombre]));
    return assets
      .flatMap(a =>
        a.codigo && a.id_equipamento && a.estatus !== 'INACTIVO'
          ? [
              {
                key: a.id,
                name: a.codigo,
                category: names.get(a.id_equipamento ?? '') ?? 'Otros',
              },
            ]
          : [],
      )
      .sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }, [assets, types]);
  const rows = useMemo(() => {
    if (!data) return [];
    const byId = new Map(targets.map(t => [t.key, t]));
    const back = global
      ? '/admin/checklist/extraordinarios?inmueble=' +
        propertyId +
        '&semana=' +
        monday +
        (day ? '&dia=' + day : '')
      : propertyChecklistHref(propertyId, 'extraordinarios');
    return data.rows.map<Inspection>(r => ({
      id: r.id,
      asset: byId.get(r.asset_id) ?? {
        key: r.asset_id,
        name: r.asset?.codigo ?? 'Sin código',
        category: 'Otros',
      },
      person: { key: r.technician_id, name: displayName(r.technician) },
      start: r.start_date,
      end: r.end_date,
      reason: r.reason,
      done: !!r.response,
      href: r.response
        ? global
          ? '/admin/checklist/' +
            r.response.id +
            '?returnTo=' +
            encodeURIComponent(back)
          : propertyChecklistResponseHref(propertyId, r.response.id, back)
        : undefined,
    }));
  }, [data, targets, propertyId, global, monday, day]);
  if (data === undefined)
    return <LoadingPanel>Cargando inspecciones…</LoadingPanel>;
  if (!data)
    return (
      <p role="alert">
        No se pudieron cargar las inspecciones.{' '}
        <button
          onClick={() => {
            setData(undefined);
            retry(n => n + 1);
          }}>
          Reintentar
        </button>
      </p>
    );
  if (global && draft && !draft.row && (!targets.length || !data.team.length))
    return (
      <div className={s.empty}>
        {!targets.length
          ? 'Este inmueble no tiene activos disponibles.'
          : 'Este inmueble no tiene técnicos asignados.'}
      </div>
    );
  const people = new Map(data.team.map(p => [p.key, p]));
  for (const row of rows) people.set(row.person.key, row.person);
  const list = [...people.values()];
  const term = normalize(search);
  const filtered = rows.filter(
    r =>
      (!member || r.person.key === member) &&
      (!term ||
        normalize(
          [r.asset.name, r.asset.category, r.reason, r.person.name].join(' '),
        ).includes(term)),
  );
  function move(offset: number) {
    changeWeek(offset ? shiftDay(monday, offset * 7) : '');
    setSelected('');
  }
  function create(next: Draft) {
    if (busy) return;
    origin.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    setError('');
    setDraft({
      ...next,
      start:
        next.row?.start ??
        (day >= today ? day : monday > today ? monday : today),
    });
    requestAnimationFrame(() => {
      workspace.current
        ?.querySelector<HTMLElement>('form [role="combobox"]')
        ?.focus({ preventScroll: true });
      workspace.current?.scrollIntoView({
        block: 'start',
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches
          ? 'instant'
          : 'smooth',
      });
    });
  }
  function cancel() {
    setError('');
    setDraft(null);
    if (global) changeWeek(monday, day);
    requestAnimationFrame(() => origin.current?.focus());
  }
  async function save(r: Inspection, remove = false) {
    if (busy || r.done || !data) return;
    setError('');
    setBusy(true);
    try {
      let id = r.id;
      const editing = !!draft?.row || remove;
      const result = await getSupabaseClient().rpc(
        'manage_extraordinary_inspection',
        {
          p_id: editing ? id : null,
          p_property: propertyId,
          p_asset: r.asset.key,
          p_technician: r.person.key,
          p_reason: r.reason,
          p_start: r.start,
          p_end: r.end,
          p_delete: remove,
        },
      );
      if (result.error) throw result.error;
      id = result.data;
      const rest = data.rows.filter(x => x.id !== id);
      setData({
        ...data,
        rows: remove
          ? rest
          : [
              {
                id,
                asset_id: r.asset.key,
                technician_id: r.person.key,
                reason: r.reason,
                start_date: r.start,
                end_date: r.end,
                asset: { codigo: r.asset.name, id_property: propertyId },
                technician: {
                  email: '',
                  first_name: r.person.name,
                  last_name: null,
                },
                response: null,
              },
              ...rest,
            ],
      });
      setDraft(null);
      setSelected('');
      if (remove && global) changeWeek(monday, day);
      if (!remove) {
        setStatus('');
        setSearch('');
        setMember('');
        setSelected(id);
        changeWeek(
          weekOf(r.start <= today && today <= r.end ? today : r.start),
        );
        requestAnimationFrame(() =>
          workspace.current
            ?.querySelector<HTMLElement>('[data-active="true"] button')
            ?.focus(),
        );
      }
    } catch {
      setError(
        'No se pudo guardar. Actualiza la página y revisa la asignación.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      ref={workspace}
      aria-label="Inspecciones extraordinarias"
      className={s.workspace}>
      <div className={s.top}>
        {!draft && (
          <div className={s.weekHead}>
            <div>
              <button
                type="button"
                aria-label="Semana anterior"
                onClick={() => move(-1)}>
                <ChevronLeft size={17} />
              </button>
              <button type="button" onClick={() => move(0)}>
                Hoy
              </button>
              <button
                type="button"
                aria-label="Semana siguiente"
                onClick={() => move(1)}>
                <ChevronRight size={17} />
              </button>
            </div>
            <DateField
              label="Ir a fecha"
              caption={
                day
                  ? dateLabel(day, true)
                  : dateLabel(
                      monday,
                      monday.slice(0, 4) !== sunday.slice(0, 4),
                    ) +
                    ' – ' +
                    dateLabel(sunday, true)
              }
              value={day || (monday === weekOf(today) ? today : monday)}
              allowClear={false}
              onChange={d => {
                setDay(d);
                setSelected('');
              }}
            />
          </div>
        )}

        {!draft && (
          <button
            type="button"
            className={s.primary}
            disabled={busy || !targets.length || !data.team.length}
            onClick={() =>
              create({ technician: data.team.find(t => t.key === member)?.key })
            }>
            <Plus size={16} />
            Nueva inspección
          </button>
        )}
      </div>
      {draft && (
        <InspectionForm
          busy={busy}
          error={error}
          draft={draft}
          today={today}
          team={data.team}
          targets={targets}
          cancel={cancel}
          add={save}
        />
      )}
      <div hidden={!!draft} className={s.results}>
        {!!rows.length && (
          <div className={s.filters}>
            <label>
              <Search size={16} />
              <input
                type="search"
                placeholder="Buscar activo, motivo o técnico"
                aria-label="Buscar inspecciones"
                value={search}
                onChange={e => setSearch(e.target.value)}
              />
            </label>

            <FilterPicker
              className={s.picker}
              label="Filtrar por técnico"
              noun="técnico"
              value={member}
              onChange={setMember}
              allLabel="Todos los técnicos"
              options={list}
            />
          </div>
        )}
        {!draft && error && <p role="alert">{error}</p>}
        {rows.length || (targets.length && data.team.length) ? (
          <InspectionViews
            remove={r => save(r, true)}
            busy={busy}
            monday={monday}
            day={day}
            changeDay={setDay}
            today={today}
            rows={filtered}
            status={status}
            changeStatus={setStatus}
            team={data.team}
            create={create}
            selected={selected}
            select={setSelected}
          />
        ) : (
          <div className={s.empty}>
            {!targets.length
              ? 'Este inmueble no tiene activos disponibles.'
              : !data.team.length
                ? 'Este inmueble no tiene técnicos asignados.'
                : 'Aún no hay inspecciones extraordinarias en este inmueble.'}
          </div>
        )}
      </div>
    </section>
  );
}
