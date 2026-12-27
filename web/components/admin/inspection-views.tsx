import { useState } from 'react';
import Link from 'next/link';
import { Pencil, Trash2, ChevronDown, ChevronRight, Plus } from 'lucide-react';
import { shiftDay } from '@/lib/checklist-period';
import { HistoryPager } from './history-controls';
import s from './inspection-workspace.module.css';

export interface Person {
  key: string;
  name: string;
}
export interface Inspection {
  id: string;
  person: Person;
  asset: Person & { category: string };
  start: string;
  end: string;
  reason: string;
  done: boolean;
  href?: string;
  manageHref?: string;
}
export interface Draft {
  row?: Inspection;
  technician?: string;
  start?: string;
}
const states = {
  pending: { label: 'Pendiente', plural: 'Pendientes' },
  next: { label: 'Programada', plural: 'Programadas' },
  overdue: { label: 'Vencida', plural: 'Vencidas' },
  done: { label: 'Realizada', plural: 'Realizadas' },
};
const keys = Object.keys(states) as (keyof typeof states)[];
function state(r: Inspection, today: string) {
  return r.done
    ? 'done'
    : r.end < today
      ? 'overdue'
      : r.start > today
        ? 'next'
        : 'pending';
}
function date(day: string, year = false) {
  return new Date(day + 'T12:00:00')
    .toLocaleDateString('es-PE', {
      day: 'numeric',
      month: 'short',
      ...(year ? { year: 'numeric' } : {}),
    })
    .replaceAll(' de ', ' ');
}
function period(r: Inspection) {
  return (
    (r.start === r.end
      ? ''
      : date(r.start, r.start.slice(0, 4) !== r.end.slice(0, 4)) + ' – ') +
    date(r.end, true)
  );
}
interface Props {
  busy: boolean;
  remove?: (r: Inspection) => void;
  monday: string;
  day: string;
  changeDay: (d: string) => void;
  today: string;
  rows: Inspection[];
  status: string;
  changeStatus: (v: string) => void;
  team: Person[];
  create?: (d: Draft) => void;
  selected: string;
  select: (id: string) => void;
}
function Status({ row, today }: { row: Inspection; today: string }) {
  const key = state(row, today);
  return (
    <span className={s.status} data-state={key}>
      <i />
      {states[key].label}
    </span>
  );
}
function Technician({
  person,
  team,
  create,
}: { person: Person } & Pick<Props, 'team' | 'create'>) {
  const label = 'Asignar inspección a ' + person.name;
  return (
    <span className={s.name}>
      {person.name}
      {create && team.some(t => t.key === person.key) && (
        <button
          type="button"
          className={s.assign}
          aria-label={label}
          title={label}
          onClick={() => create({ technician: person.key })}>
          <Plus size={15} aria-hidden />
        </button>
      )}
    </span>
  );
}
function Detail({
  row,
  create,
  remove,
  busy,
}: { row: Inspection } & Pick<Props, 'create' | 'remove' | 'busy'>) {
  const [confirm, setConfirm] = useState(false);
  return (
    <>
      <div className={s.detail}>
        <div>
          <small>Motivo de la inspección</small>
          <strong>{row.reason}</strong>
        </div>
        <div>
          <small>Plazo</small>
          {period(row)}
        </div>
        {row.manageHref && !row.done && (
          <Link href={row.manageHref}>
            Gestionar <ChevronRight size={14} />
          </Link>
        )}
        {!row.done && !row.manageHref && create && remove && (
          <div className={s.actions}>
            {confirm ? (
              <>
                <span>¿Eliminar esta inspección?</span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirm(false)}>
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => remove(row)}
                  className={s.danger}>
                  Sí, eliminar
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => create({ row, technician: row.person.key })}>
                  <Pencil size={14} />
                  Editar
                </button>
                <button
                  type="button"
                  disabled={busy}
                  className={s.danger}
                  onClick={() => setConfirm(true)}>
                  <Trash2 size={14} />
                  Eliminar
                </button>
              </>
            )}
          </div>
        )}
        {row.href && (
          <Link href={row.href}>
            Ver respuesta <ChevronRight size={14} />
          </Link>
        )}
      </div>
    </>
  );
}
const weekdays = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
function List({
  remove,
  busy,
  rows,
  today,
  select,
  selected,
  team,
  create,
  monday,
  day,
  changeDay,
}: Props) {
  const [page, setPage] = useState(() =>
    Math.max(0, Math.floor(rows.findIndex(r => r.id === selected) / 10)),
  );
  const current = Math.min(page, Math.max(0, Math.ceil(rows.length / 10) - 1));
  const days = weekdays.map((_, i) => shiftDay(monday, i));
  return (
    <div className={s.list}>
      <div className={s.columns}>
        <span>Activo y técnico</span>
        <span>Estado</span>
        <div className={s.days} role="group" aria-label="Filtrar por día">
          {days.map((d, i) => (
            <button
              type="button"
              key={d}
              aria-label={date(d, true)}
              aria-pressed={day === d}
              aria-current={today === d ? 'date' : undefined}
              onClick={() => changeDay(d === day ? '' : d)}>
              {weekdays[i]}
              <b>{Number(d.slice(-2))}</b>
            </button>
          ))}
        </div>
      </div>
      {!rows.length && (
        <p className={s.empty}>
          {day
            ? 'Sin inspecciones para este día.'
            : 'Sin inspecciones esta semana.'}
        </p>
      )}
      {rows.slice(current * 10, current * 10 + 10).map(row => {
        const active = row.id === selected;
        const due = row.end === today && !row.done;
        const first = days.findIndex(d => d >= row.start);
        const last = row.end >= days[6] ? 6 : days.indexOf(row.end);
        return (
          <div className={s.record} key={row.id}>
            <div className={s.row} data-active={active}>
              <div className={s.identity}>
                <button
                  className={s.asset}
                  type="button"
                  aria-expanded={active}
                  onClick={() => select(active ? '' : row.id)}>
                  <b>{row.asset.name}</b>
                  <small>{row.asset.category}</small>
                </button>
                <Technician person={row.person} team={team} create={create} />
              </div>
              <div className={s.progress}>
                <Status row={row} today={today} />
                <time className={s.due} data-today={due} dateTime={row.end}>
                  {due
                    ? 'Vence hoy'
                    : date(row.end, row.end.slice(0, 4) !== today.slice(0, 4))}
                </time>
              </div>
              <div
                className={s.track}
                data-state={state(row, today)}
                aria-label={period(row) + ', ' + row.reason}
                title={row.reason}
                role="img">
                {days.map((d, i) => (
                  <i
                    key={d}
                    data-selected={day === d}
                    data-today={today === d}
                    style={{ gridColumn: i + 1 }}>
                    <span>{Number(d.slice(-2))}</span>
                  </i>
                ))}
                <strong
                  data-before={row.start < monday}
                  data-after={row.end > days[6]}
                  style={{
                    gridColumn: first + 1 + ' / span ' + (last - first + 1),
                  }}>
                  <span>{row.reason}</span>
                </strong>
              </div>
              <ChevronDown size={15} />
            </div>
            <div
              className={s.fold}
              data-open={active}
              inert={!active}
              aria-hidden={!active}>
              <div>
                <Detail
                  key={String(active)}
                  row={row}
                  create={create}
                  remove={remove}
                  busy={busy}
                />
              </div>
            </div>
          </div>
        );
      })}
      <HistoryPager
        label="inspecciones"
        count={rows.length}
        size={10}
        page={current}
        go={setPage}
      />
    </div>
  );
}

export function InspectionViews(props: Props) {
  const { today, monday, day, status, changeStatus } = props;
  const end = day || shiftDay(monday, 6);
  const rows = props.rows.filter(
    r => r.start <= end && r.end >= (day || monday),
  );
  const rank = { pending: 0, overdue: 1, next: 2, done: 3 };
  const filtered = rows
    .filter(r => !status || state(r, today) === status)
    .sort((a, b) => {
      const key = state(a, today);
      return (
        rank[key] - rank[state(b, today)] ||
        (key === 'done' || key === 'overdue'
          ? b.end.localeCompare(a.end)
          : a.end.localeCompare(b.end))
      );
    });
  const listKey = [monday, day, status, filtered[0]?.id, filtered.length].join(
    '/',
  );
  return (
    <div className={s.view}>
      <div
        className={s.totals}
        role="group"
        aria-label="Estado de las inspecciones">
        {(['', ...keys] as const).map(key => (
          <button
            type="button"
            key={key}
            aria-pressed={status === key}
            data-state={key}
            onClick={() => changeStatus(key === status ? '' : key)}>
            <span>
              {key && <i />}
              {key ? states[key].plural : 'Todas'}
            </span>
            <b>
              {key
                ? rows.filter(r => state(r, today) === key).length
                : rows.length}
            </b>
          </button>
        ))}
      </div>
      <List {...props} key={listKey} rows={filtered} />
    </div>
  );
}
