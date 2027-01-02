'use client';

import { LoadingPanel, RequestStatus } from '@/components/ui/request-status';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  CalendarDays,
  ListTree,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Pencil,
  Plus,
  Search,
  X,
} from 'lucide-react';

import { useScheduleOverrides } from '@/hooks/admin/use-schedule-overrides';
import {
  effectiveRule,
  hasChanges,
  revisionAt,
  type ScheduleHistory,
} from '@/lib/checklist-schedule-override';
import {
  VrfSchedules,
  systemCode,
  systemSearch,
  type VrfSystem,
} from './vrf-schedules';
import { AssetScheduleSection } from './asset-schedule-editor';
import { useAdminChecklist } from '@/hooks/admin/use-admin-checklist';
import { useLimaDay } from '@/hooks/use-checklist-report';
import {
  categoryName,
  propertyChecklistGroups,
  type ChecklistAsset,
} from '@/lib/checklist-components';
import { shiftDay } from '@/lib/checklist-period';
import { scheduleWindow } from '@/lib/checklist-schedule-day';
import { getSupabaseClient } from '@/lib/supabase-browser';
import { getAdminChecklistWorkdayCalendar } from '@/services/admin/checklist.service';
import type {
  AdminChecklistScheduleRow as Rule,
  AdminEquipmentTypeRow,
  AdminPropertyRow,
} from '@/types/admin';
import {
  ScheduleChecklistScope,
  type ScheduleTarget,
} from './schedule-checklist-scope';
import { frequency } from './checklist-review';
import { FilterPicker } from './operation-subcategory-picker';
import { ScheduleRuleEditor } from './schedule-rule-editor';
import s from './property-schedules.module.css';

type Asset = ChecklistAsset & {
  ubicacion?: string | null;
  detalle_ubicacion?: string | null;
};
type Calendar = Awaited<ReturnType<typeof getAdminChecklistWorkdayCalendar>>;
interface Scope {
  rule: Rule;
  category: string;
  vrf?: boolean;
  systems?: VrfSystem[];
  owner: string;
  name: string;
  part: string;
  targets: ScheduleTarget[];
  match: string;
  individual?: ScheduleTarget;
}
type Edit = (rule: Rule) => void;

const views = [
  ['categorias', 'Por categoría', ListTree],
  ['semana', 'Semana', CalendarDays],
] as const;
const weekdays = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const sorter = new Intl.Collator('es', { numeric: true, sensitivity: 'base' });
const normalize = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
const dateText = (day: string, year = true) =>
  new Intl.DateTimeFormat('es-PE', {
    day: 'numeric',
    month: 'short',
    year: year ? 'numeric' : undefined,
    timeZone: 'UTC',
  }).format(new Date(day));
const time = (rule: Rule) =>
  rule.window_start.slice(0, 5) + ' – ' + rule.window_end.slice(0, 5);
const period = (rule: Rule) =>
  rule.end_date
    ? (rule.start_date ? dateText(rule.start_date) + ' – ' : 'Hasta ') +
      dateText(rule.end_date)
    : rule.start_date
      ? 'Desde ' + dateText(rule.start_date)
      : 'Sin fecha de fin';
const nameOf = (scope: Scope) =>
  [scope.name, scope.part].filter(Boolean).join(' · ');
const count = (n: number) => n + ' ' + (n === 1 ? 'activo' : 'activos');
const scopeCount = (rows: Scope[]) => {
  const a = assetsIn(rows.filter(r => !r.vrf)),
    v = assetsIn(rows.filter(r => r.vrf));
  return [a ? count(a) : '', v ? v + (v === 1 ? ' sistema' : ' sistemas') : '']
    .filter(Boolean)
    .join(' · ');
};
const availability = (n: number) =>
  n === 1 ? '1 programación disponible' : n + ' programaciones disponibles';
const assetsIn = (rows: Scope[]) =>
  new Set(rows.flatMap(r => r.targets.map(a => a.physicalId))).size;
function statusOf({ rule, targets }: Scope, today: string) {
  if (!rule.is_active) return 'Pausada';
  if (rule.end_date && rule.end_date < today) return 'Finalizada';
  if (!targets.length) return 'Sin activos';
  if (rule.start_date && rule.start_date > today) return 'Próxima';
  return 'Vigente';
}
function scopesOf(
  rules: Rule[],
  assets: Asset[],
  types: AdminEquipmentTypeRow[],
  systems: VrfSystem[],
): Scope[] {
  const byId = new Map(assets.map(a => [a.id, a]));
  const names = new Map(types.map(type => [type.id, type]));
  const groups = propertyChecklistGroups(assets, types);
  return rules
    .map(rule => {
      const type = rule.equipamento_id;
      const vrf = names.get(type)?.abreviatura === 'VRF';
      const parent =
        groups.find(g => g.targets.some(t => t.id === type)) ??
        groups.find(g => g.value === type);
      const item = parent?.targets.find(t => t.id === type);
      const owner = parent?.value ?? type;
      const source = names.get(owner);
      const category = source?.systemName || rule.systemName;
      const name = categoryName(source?.nombre || rule.equipmentName);
      const part =
        owner !== type
          ? (item?.label ?? '')
          : parent?.targets.some(t => t.id !== type)
            ? 'Sin subcomponentes'
            : '';
      const targets: ScheduleTarget[] = [];
      if (vrf) {
        for (const system of systems) {
          if (!system.lead) continue;
          targets.push({
            id: system.lead,
            physicalId: system.lead,
            code: systemCode(system),
            vrfNumber: system.num,
            search: systemSearch(system),
            location: null,
            detail: null,
          });
        }
      } else
        for (const id of item?.assets.keys() ?? []) {
          const child = byId.get(id);
          if (!child) continue;
          const physical = child.checklist_parent_id
            ? byId.get(child.checklist_parent_id)
            : child;
          if (!physical) continue;
          targets.push({
            id,
            physicalId: physical.id,
            code: physical.codigo || child.codigo || 'Sin código',
            search: normalize([physical.codigo, child.codigo].join(' ')),
            location: physical.ubicacion ?? child.ubicacion ?? null,
            detail:
              physical.detalle_ubicacion ?? child.detalle_ubicacion ?? null,
          });
        }
      targets.sort((a, b) => sorter.compare(a.code, b.code));
      const match = normalize(
        [
          category,
          name,
          part,
          rule.equipmentName,
          ...(vrf ? systems.map(systemSearch) : targets.map(a => a.search)),
        ].join(' '),
      );
      return {
        vrf,
        systems: vrf ? systems : undefined,
        rule,
        category,
        name,
        owner,
        part,
        targets,
        match,
      };
    })
    .sort(
      (a, b) =>
        sorter.compare(a.category, b.category) ||
        sorter.compare(a.name, b.name) ||
        sorter.compare(a.part, b.part),
    );
}

function Header({
  scope,
  edit,
  today,
}: {
  scope: Scope;
  edit: Edit;
  today: string;
}) {
  const status = statusOf(scope, today);
  return (
    <div className={s.detailHead}>
      <div>
        <h3>{scope.name}</h3>
        <p>
          <span data-status={status}>{status}</span>
          <span className={s.validity}>
            <CalendarDays size={14} aria-hidden />
            {period(scope.rule)}
          </span>
        </p>
      </div>
      {!!scope.targets.length && (
        <button
          type="button"
          className={s.edit}
          onClick={() => edit(scope.rule)}>
          <Pencil size={14} aria-hidden />
          {scope.vrf ? 'Editar horario base' : 'Editar'}
        </button>
      )}
    </div>
  );
}

interface ViewProps {
  rows: Scope[];
  today: string;
  history: ScheduleHistory;
  select: (typeId: string, code?: string) => void;
}

/** Por día, cada destino pertenece al grupo base o a su propia excepción, nunca a ambos. */
function dayScopes(
  scope: Scope,
  day: string,
  history: ScheduleHistory,
  query: string,
) {
  const matching = query
    ? scope.targets.filter(t => t.search.includes(query))
    : [];
  // Un sistema incompleto es visible en la configuración, pero no tiene turnos.
  if (
    scope.vrf &&
    query &&
    !matching.length &&
    scope.systems?.some(system => systemSearch(system).includes(query))
  )
    return [];
  const targets = matching.length ? matching : scope.targets;
  if (scope.vrf)
    return targets.map(target => ({
      ...scope,
      targets: [target],
      individual: target,
      rule: effectiveRule(
        scope.rule,
        revisionAt(history, scope.rule.id, target.id, day),
      ),
    }));
  if (!history.has(scope.rule.id)) return [{ ...scope, targets }];
  const standard: ScheduleTarget[] = [];
  const individual: Scope[] = [];
  for (const target of targets) {
    const row = revisionAt(history, scope.rule.id, target.id, day);
    if (!hasChanges(row)) {
      standard.push(target);
      continue;
    }
    individual.push({
      ...scope,
      rule: effectiveRule(scope.rule, row),
      targets: [target],
      individual: target,
    });
  }
  if (standard.length) individual.unshift({ ...scope, targets: standard });
  return individual;
}

function Week({
  propertyId,
  rows,
  today,
  select,
  history,
  query,
  date,
  setDate,
}: ViewProps & {
  propertyId: string;
  query: string;
  date?: string;
  setDate: (day?: string) => void;
}) {
  const [calendar, setCalendar] = useState<Calendar | null>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let cancelled = false;
    getAdminChecklistWorkdayCalendar(getSupabaseClient()).then(
      result => {
        if (!cancelled) setCalendar(result);
      },
      () => {
        if (!cancelled) setCalendar(null);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [attempt]);
  const selected = date ?? today;
  if (!calendar)
    return calendar === null ? (
      <p className={s.empty} role="alert">
        No se pudo leer el calendario.{' '}
        <button
          onClick={() => {
            setCalendar(undefined);
            retry(a => a + 1);
          }}>
          Reintentar
        </button>
      </p>
    ) : (
      <RequestStatus>Cargando semana…</RequestStatus>
    );
  const monday = shiftDay(selected, 1 - (new Date(selected).getUTCDay() || 7));
  const week = weekdays.map((title, i) => {
    const day = shiftDay(monday, i);
    const records = rows
      .filter(r => r.targets.length)
      .flatMap(scope => dayScopes(scope, day, history, query))
      .flatMap(scope => {
        const window = scheduleWindow(scope.rule, day, calendar);
        return window ? [{ scope, window }] : [];
      });
    const special =
      calendar.exceptions.find(
        e => e.property_id === propertyId && e.exception_date === day,
      ) ??
      calendar.exceptions.find(e => !e.property_id && e.exception_date === day);
    const exception = special && !special.is_working_day ? special : undefined;
    return { day, title, records, exception };
  });
  const current = week.find(entry => entry.day === selected)!;
  const periods = new Map<
    string,
    { slot: string; frequency: string; range: string; items: Scope[] }
  >();
  for (const { scope, window } of current.records) {
    const slot = time(scope.rule);
    const key = [slot, scope.rule.frequency, window.start, window.end].join(
      '|',
    );
    const range =
      window.start === window.end
        ? ''
        : dateText(window.start, false) + ' – ' + dateText(window.end);
    const group = periods.get(key) ?? {
      slot,
      frequency: frequency[scope.rule.frequency],
      range,
      items: [],
    };
    group.items.push(scope);
    periods.set(key, group);
  }
  const agenda = [...periods.values()].sort(
    (a, b) =>
      a.slot.localeCompare(b.slot) || a.frequency.localeCompare(b.frequency),
  );
  return (
    <section className={s.week}>
      <div className={s.planner}>
        <header>
          <h2>
            {dateText(monday, false)} – {dateText(week[6].day)}
          </h2>
          <div>
            <button
              type="button"
              onClick={() => setDate(undefined)}
              disabled={today === selected}>
              Hoy
            </button>
            <button
              type="button"
              aria-label="Semana anterior"
              onClick={() => setDate(shiftDay(selected, -7))}>
              <ChevronLeft size={17} />
            </button>
            <button
              type="button"
              aria-label="Semana siguiente"
              onClick={() => setDate(shiftDay(selected, 7))}>
              <ChevronRight size={17} />
            </button>
          </div>
        </header>
        <div
          className={s.days}
          role="group"
          aria-label="Programaciones disponibles por día">
          {week.map(({ title, day, exception, records }) => (
            <button
              type="button"
              key={day}
              data-off={!records.length}
              aria-current={day === today ? 'date' : undefined}
              aria-pressed={day === selected}
              onClick={() => setDate(day)}
              title={exception?.description || availability(records.length)}
              aria-label={dateText(day) + ', ' + availability(records.length)}>
              <span>{title}</span>
              <strong>{Number(day.slice(-2))}</strong>
              <small>
                {records.length || '—'}
                {records.length > 0 && (
                  <span>
                    {records.length === 1 ? ' disponible' : ' disponibles'}
                  </span>
                )}
              </small>
            </button>
          ))}
        </div>
      </div>
      <div key={selected} className={s.agenda}>
        <div className={s.agendaTitle}>
          <h2>Horarios del {dateText(selected, false)}</h2>
          {current.records.length > 0 && (
            <span>{availability(current.records.length)}</span>
          )}
        </div>
        {agenda.map(({ slot, frequency: freq, range, items }) => (
          <div key={slot + freq + range} className={s.session}>
            <div className={s.start}>
              <Clock3 size={16} aria-hidden />
              <strong>{slot === '00:00 – 23:59' ? 'Todo el día' : slot}</strong>
            </div>
            <section className={s.block}>
              <header>
                <h2>{freq}</h2>
                {range && <span>{range}</span>}
                <strong>{scopeCount(items)}</strong>
              </header>
              <div className={s.sessionList}>
                {items.map(r => (
                  <button
                    type="button"
                    key={r.individual?.id ?? r.rule.id}
                    onClick={() =>
                      select(r.rule.equipamento_id, r.individual?.code)
                    }>
                    <span>
                      {r.individual
                        ? r.vrf
                          ? r.individual.code
                          : r.individual.code + ' · ' + nameOf(r)
                        : nameOf(r)}
                    </span>
                    <small>
                      {r.vrf
                        ? 'Sistema'
                        : r.individual
                          ? 'Individual'
                          : r.targets.length}
                    </small>
                    <ChevronRight size={15} aria-hidden />
                  </button>
                ))}
              </div>
            </section>
          </div>
        ))}
        {!agenda.length && (
          <div className={s.empty}>
            {current.exception?.description || 'Sin horarios para este día'}
          </div>
        )}
      </div>
    </section>
  );
}

function ByCategory({
  rows,
  today,
  edit,
  query,
  chosen,
  select,
  history,
  refresh,
}: ViewProps & {
  edit: Edit;
  query: string;
  chosen: string | null;
  refresh: () => void;
}) {
  const tray = useRef<HTMLDivElement>(null);
  const owners = new Map<string, Scope[]>();
  rows.forEach(item => {
    const group = owners.get(item.owner) ?? [];
    group.push(item);
    owners.set(item.owner, group);
  });
  const selected =
    rows.find(r => r.rule.equipamento_id === chosen) ??
    rows.find(r => statusOf(r, today) === 'Vigente') ??
    rows[0];
  const { rule } = selected;
  const parts = owners.get(selected.owner)!;
  // Keep the selection visible inside the list without scrolling the whole page.
  useEffect(() => {
    const box = tray.current;
    const active = box?.querySelector('button[aria-pressed="true"]');
    if (!box || !active) return;
    const keepVisible = () => {
      const rect = active.getBoundingClientRect();
      const frame = box.getBoundingClientRect();
      const top =
        frame.top +
        (active.closest('section')?.querySelector('h3')?.getBoundingClientRect()
          .height ?? 0);
      if (rect.top < top) box.scrollTop += rect.top - top;
      else if (rect.bottom > frame.bottom)
        box.scrollTop += rect.bottom - frame.bottom;
      if (rect.left < frame.left || rect.right > frame.right)
        box.scrollLeft += rect.left - frame.left;
    };
    const observer = new ResizeObserver(keepVisible);
    observer.observe(box);
    return () => observer.disconnect();
  }, [selected.owner, rows]);

  const categories = Array.from(new Set(rows.map(r => r.category)));
  return (
    <div className={s.inbox}>
      <div
        ref={tray}
        className={s.tray}
        role="group"
        aria-label="Tipos de activo">
        {categories.map(cat => (
          <section key={cat}>
            <h3>{cat}</h3>
            <div>
              {[...owners.entries()]
                .filter(([, items]) => items[0].category === cat)
                .map(([owner, items]) => {
                  const entry =
                    items.find(r => r.targets.length && r.rule.is_active) ??
                    items[0];
                  return (
                    <button
                      type="button"
                      key={owner}
                      aria-pressed={owner === selected.owner}
                      onClick={() => select(entry.rule.equipamento_id)}>
                      <span>{entry.name}</span>
                      <small>{assetsIn(items)}</small>
                      <ChevronRight size={14} aria-hidden />
                    </button>
                  );
                })}
            </div>
          </section>
        ))}
      </div>
      <section className={s.focus} key={rule.id}>
        <Header scope={selected} edit={edit} today={today} />
        {parts.length === 1 && selected.part && (
          <p className={s.partName}>{selected.part}</p>
        )}
        {parts.length > 1 && (
          <div className={s.parts} role="group" aria-label="Subcomponentes">
            {parts.map(row => (
              <button
                type="button"
                key={row.rule.id}
                aria-pressed={selected === row}
                onClick={() => select(row.rule.equipamento_id)}>
                {row.part || row.name}
              </button>
            ))}
          </div>
        )}
        <div className={s.pattern}>
          <div className={s.facts}>
            <span>
              Frecuencia<strong>{frequency[rule.frequency]}</strong>
            </span>
            <span>
              Horario
              <strong>
                {selected.vrf && time(rule) === '00:00 – 23:59'
                  ? 'Todo el día'
                  : time(rule)}
              </strong>
            </span>
            <span>
              Registros por {selected.vrf ? 'sistema' : 'activo'}
              <strong>{rule.occurrences_per_day}</strong>
            </span>
          </div>
          {rule.work_days?.length ? (
            <div className={s.weekdays} aria-label="Días habilitados">
              {weekdays.map((day, i) => (
                <span key={day} data-on={rule.work_days?.includes(i + 1)}>
                  {day}
                  <span className="sr-only">
                    {rule.work_days?.includes(i + 1)
                      ? ' habilitado'
                      : ' inhabilitado'}
                  </span>
                </span>
              ))}
            </div>
          ) : (
            <p>Calendario general</p>
          )}
        </div>
        {selected.vrf ? (
          <AssetScheduleSection
            rule={rule}
            title={nameOf(selected)}
            history={history}
            targets={selected.targets}
            today={today}
            refresh={refresh}>
            <VrfSchedules
              rule={rule}
              systems={selected.systems ?? []}
              targets={selected.targets}
              today={today}
              history={history}
              query={query}
            />
          </AssetScheduleSection>
        ) : selected.targets.length ? (
          <AssetScheduleSection
            rule={rule}
            title={nameOf(selected)}
            history={history}
            targets={selected.targets}
            today={today}
            refresh={refresh}>
            <ScheduleChecklistScope
              propertyId={rule.property_id}
              typeId={rule.equipamento_id}
              targets={selected.targets}
              query={query}
            />
          </AssetScheduleSection>
        ) : (
          <p className={s.notice}>Sin activos asignados</p>
        )}
      </section>
    </div>
  );
}

export default function PropertySchedules({
  property,
  assets,
}: {
  property: AdminPropertyRow;
  assets: Asset[];
}) {
  const params = useSearchParams();
  const view =
    params.get('programacion') === 'semana' ? 'semana' : 'categorias';
  const chosen = params.get('tipoProgramado');
  const [date, setDate] = useState<string>();
  const top = useRef<HTMLElement>(null);
  const today = useLimaDay();
  const checklist = useAdminChecklist('schedule', property);
  const { schedules, equipmentTypes } = checklist;
  const { history, refresh } = useScheduleOverrides(schedules);
  const [editing, setEditing] = useState(() => !!params.get('schedEqType'));
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [status, setStatus] = useState('');
  const [attempt, retry] = useState(0);
  const [systems, setSystems] = useState<{
    site: string;
    attempt: number;
    data: VrfSystem[] | null;
  }>();
  const vrfType = equipmentTypes.find(t => t.abreviatura === 'VRF')?.id;
  const needSystems =
    !!vrfType &&
    (schedules.some(r => r.equipamento_id === vrfType) ||
      assets.some(a => a.id_equipamento === vrfType));
  useEffect(() => {
    if (!needSystems) return;
    const ctrl = new AbortController();
    getSupabaseClient()
      .rpc('gema_vrf_schedule_scope', { p: property.id })
      .abortSignal(ctrl.signal)
      .then(({ data, error }) => {
        if (!ctrl.signal.aborted)
          setSystems({ site: property.id, attempt, data: error ? null : data });
      });
    return () => ctrl.abort();
  }, [property.id, needSystems, attempt]);
  const scope =
    systems?.site === property.id && systems.attempt === attempt
      ? systems.data
      : undefined;
  const all = useMemo(
    () => scopesOf(schedules, assets, equipmentTypes, scope ?? []),
    [schedules, assets, equipmentTypes, scope],
  );
  const query = normalize(search);
  const categories = Array.from(new Set(all.map(r => r.category))).map(
    name => ({ name, key: name }),
  );
  const states = Array.from(new Set(all.map(r => statusOf(r, today)))).map(
    name => ({ name, key: name }),
  );
  // A parent rule with only active subcomponents is accessible under “Sin activos”.
  const rows = useMemo(
    () =>
      all.filter(
        r =>
          (!category || r.category === category) &&
          (!query || r.match.includes(query)) &&
          (view === 'semana' ||
            (status
              ? statusOf(r, today) === status
              : !(r.part && !r.targets.length))),
      ),
    [all, category, query, view, status, today],
  );
  function change(key: string, typeId?: string) {
    const url = new URL(window.location.href);
    if (key === 'semana') url.searchParams.set('programacion', 'semana');
    else url.searchParams.delete('programacion');
    if (typeId) url.searchParams.set('tipoProgramado', typeId);
    if (typeId && typeId !== chosen) url.searchParams.delete('sistema');
    if (key !== view) window.history.pushState(null, '', url);
    else window.history.replaceState(null, '', url);
  }
  function select(typeId: string, code?: string) {
    if (view === 'semana') {
      setStatus('');
      if (code) setSearch(code);
      const header = top.current;
      if (header && header.getBoundingClientRect().top < 60)
        header.scrollIntoView({
          block: 'start',
          behavior: window.matchMedia('(prefers-reduced-motion: reduce)')
            .matches
            ? 'instant'
            : 'smooth',
        });
    }
    change('categorias', typeId);
  }
  function edit(rule: Rule) {
    checklist.handleSelectSchedule(rule);
    setEditing(true);
  }
  const props = { rows, today, select };
  return (
    <div className={s.lab}>
      <header ref={top} className={s.top}>
        <div
          className={s.choices}
          role="group"
          aria-label="Vista de programaciones">
          {views.map(([key, label, Icon]) => (
            <button
              type="button"
              key={key}
              aria-pressed={key === view}
              onClick={() => change(key)}>
              <Icon size={15} aria-hidden />
              {label}
            </button>
          ))}
        </div>
        <button
          className={s.add}
          type="button"
          onClick={() => {
            checklist.handleCreateScheduleDraft();
            setEditing(true);
          }}>
          <Plus size={16} aria-hidden />
          Nueva programación
        </button>
      </header>
      <div className={s.filters}>
        <div className={s.search}>
          <Search size={16} aria-hidden />
          <input
            aria-label="Buscar programación"
            placeholder="Buscar por tipo de activo o código"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
          {search && (
            <button
              aria-label="Borrar búsqueda"
              type="button"
              onClick={() => setSearch('')}>
              <X size={15} />
            </button>
          )}
        </div>
        <FilterPicker
          label="Categoría"
          options={categories}
          allLabel="Categorías"
          noun="categoría"
          value={category}
          onChange={setCategory}
          className={s.filter}
        />
        {view !== 'semana' && (
          <FilterPicker
            label="Estado de programación"
            options={states}
            allLabel="Estados"
            noun="estado"
            value={status}
            onChange={setStatus}
            className={s.filter}
          />
        )}
      </div>
      {checklist.errorMessage && !editing && (
        <p role="alert">{checklist.errorMessage}</p>
      )}
      {needSystems && scope === null && (
        <p role="alert" className={s.empty}>
          No se pudieron cargar los sistemas VRV/VRF.{' '}
          <button type="button" onClick={() => retry(n => n + 1)}>
            Reintentar
          </button>
        </p>
      )}
      {history === null ? (
        <p role="alert" className={s.empty}>
          No se pudieron cargar las programaciones individuales.{' '}
          <button type="button" onClick={refresh}>
            Reintentar
          </button>
        </p>
      ) : checklist.loadingCatalogs ||
        !history ||
        (needSystems && scope === undefined) ? (
        !checklist.errorMessage && (
          <LoadingPanel>Cargando programaciones…</LoadingPanel>
        )
      ) : !rows.length ? (
        <p className={s.empty} role="status">
          {all.length
            ? 'Sin coincidencias'
            : 'Aún no hay programaciones en este inmueble.'}
        </p>
      ) : (
        <div className={s.view} key={view}>
          {view === 'semana' ? (
            <Week
              propertyId={property.id}
              {...props}
              history={history}
              query={query}
              date={date}
              setDate={setDate}
            />
          ) : (
            <ByCategory
              {...props}
              history={history}
              refresh={refresh}
              edit={edit}
              query={query}
              chosen={chosen}
            />
          )}
        </div>
      )}
      {editing && (
        <ScheduleRuleEditor
          systems={scope}
          checklist={checklist}
          assets={assets}
          onClose={() => {
            setEditing(false);
            checklist.handleClearScheduleSelection();
          }}
        />
      )}
    </div>
  );
}
