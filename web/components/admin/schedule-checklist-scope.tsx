'use client';

import { LoadingPanel } from '@/components/ui/request-status';
import { useEffect, useState } from 'react';
import { ChevronDown, ListChecks, CalendarClock } from 'lucide-react';

import { questionLabel } from '@/lib/checklist-components';
import { formatUbicacion } from '@/lib/ubicacion';
import {
  loadChecklistApplicability,
  type AssetQuestion,
} from '@/services/admin/checklist-applicability.service';
import { useAssetSchedules } from './asset-schedule-editor';
import s from './schedule-checklist-scope.module.css';

export interface ScheduleTarget {
  vrfNumber?: number;
  // The physical code is displayed, but exceptions are keyed by the responding component.
  id: string;
  code: string;
  physicalId: string;
  search: string;
  location: string | null;
  detail: string | null;
}
type ScopeData = Awaited<ReturnType<typeof loadChecklistApplicability>>;
interface Group {
  excluded: AssetQuestion[];
  assets: ScheduleTarget[];
}

function groupExceptions(targets: ScheduleTarget[], data: ScopeData) {
  const byId = new Map(
    data.assets.map(item => [item.id, item.checklist_excluded_question_ids]),
  );
  const groups = new Map<string, Group>();
  for (const asset of targets) {
    const ids = byId.get(asset.id);
    if (!ids?.length) continue;
    const excluded = data.questions.filter(q => ids.includes(q.id));
    if (!excluded.length) continue;
    const key = excluded.map(q => q.id).join(',');
    const group = groups.get(key) ?? { excluded, assets: [] };
    group.assets.push(asset);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => b.assets.length - a.assets.length);
}

function AssetCodes({
  items,
  limit = 10,
}: {
  items: ScheduleTarget[];
  limit?: number;
}) {
  const [expanded, setExpanded] = useState(false);
  const schedules = useAssetSchedules();
  return (
    <>
      <ul className={s.codes}>
        {items.slice(0, expanded ? undefined : limit).map(item => (
          <li key={item.id}>
            <button
              type="button"
              className={s.asset}
              data-custom={!!schedules?.changes.has(item.id)}
              onClick={() => schedules?.open(item)}
              aria-label={'Programación de ' + item.code}>
              <strong>{item.code}</strong>
              {item.location && (
                <span title={item.detail || undefined}>
                  {formatUbicacion(item.location)}
                </span>
              )}
              <CalendarClock size={15} aria-hidden />
              {schedules?.changes.has(item.id) && (
                <small>{schedules.changes.get(item.id)}</small>
              )}
            </button>
          </li>
        ))}
      </ul>
      {items.length > limit && (
        <button
          type="button"
          className={s.more}
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}>
          {expanded ? 'Mostrar menos' : 'Ver los ' + items.length + ' activos'}{' '}
          <ChevronDown size={14} aria-hidden />
        </button>
      )}
    </>
  );
}

function ExceptionGroup({ group, open }: { group: Group; open: boolean }) {
  const [expanded, setExpanded] = useState(open);
  return (
    <section>
      <button
        type="button"
        className={s.excluded}
        onClick={() => setExpanded(!expanded)}
        aria-expanded={expanded}>
        <span>
          <strong>
            {group.excluded.length === 1 ? 'No aplica' : 'No aplican'}
          </strong>
          {group.excluded.map(q => (
            <span key={q.id}>{questionLabel(q.text)}</span>
          ))}
        </span>
        <span>
          {group.assets.length}{' '}
          {group.assets.length === 1 ? 'activo' : 'activos'}
        </span>
        <ChevronDown size={15} aria-hidden />
      </button>
      {expanded && <AssetCodes items={group.assets} limit={30} />}
    </section>
  );
}

function ChecklistDetail({
  data,
  items,
  total,
}: {
  data: ScopeData;
  items: ScheduleTarget[];
  total: number;
}) {
  const [filter, setFilter] = useState<'all' | 'questions' | 'schedule'>('all');
  const schedule = useAssetSchedules();
  const special = items.filter(item => schedule?.changes.has(item.id));
  const own = filter === 'schedule' && !!special.length;
  const [expanded, setExpanded] = useState(false);
  const { questions, source } = data;
  const groups = groupExceptions(items, data);
  const exceptions = groups.reduce((n, g) => n + g.assets.length, 0);
  const filtered = items.length !== total;
  const showGroups =
    exceptions > 0 &&
    !own &&
    (filter === 'questions' || (filtered && exceptions === items.length));
  return (
    <>
      {questions.length > 0 ? (
        <div className={s.template}>
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}>
            <ListChecks size={17} aria-hidden />
            <strong>
              {source === 'property'
                ? 'Plantilla del inmueble'
                : 'Plantilla general'}
            </strong>
            <span>
              {questions.length}{' '}
              {questions.length === 1 ? 'pregunta' : 'preguntas'}
            </span>
            <ChevronDown size={15} aria-hidden />
          </button>
          {expanded && (
            <ol>
              {questions.map(q => (
                <li key={q.id}>{questionLabel(q.text)}</li>
              ))}
            </ol>
          )}
        </div>
      ) : (
        <p className={s.notice}>Sin preguntas configuradas</p>
      )}
      <header className={s.head}>
        <h3>
          Activos{' '}
          <span>{filtered ? items.length + ' de ' + total : total}</span>
        </h3>
        {((exceptions > 0 && !(filtered && exceptions === items.length)) ||
          (special.length > 0 && items.length > 1)) && (
          <div
            role="group"
            aria-label="Activos de la programación"
            className={s.options}>
            <button
              type="button"
              aria-pressed={!showGroups && !own}
              onClick={() => setFilter('all')}>
              Todos
            </button>
            {special.length > 0 && (
              <button
                type="button"
                aria-pressed={own}
                onClick={() => setFilter('schedule')}>
                Programación propia <strong>{special.length}</strong>
              </button>
            )}
            {exceptions > 0 && (
              <button
                type="button"
                aria-pressed={showGroups}
                onClick={() => setFilter('questions')}>
                Preguntas excluidas <strong>{exceptions}</strong>
              </button>
            )}
          </div>
        )}
      </header>
      {showGroups ? (
        <div className={s.exceptions}>
          {groups.map(group => (
            <ExceptionGroup
              key={group.excluded.map(q => q.id).join(',')}
              group={group}
              open={groups.length === 1}
            />
          ))}
        </div>
      ) : (
        <AssetCodes items={own ? special : items} />
      )}
    </>
  );
}

export function ScheduleChecklistScope({
  targets,
  propertyId,
  typeId,
  query,
}: {
  targets: ScheduleTarget[];
  propertyId: string;
  typeId: string;
  query: string;
}) {
  const [data, setData] = useState<ScopeData | null>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    loadChecklistApplicability(propertyId, typeId, signal).then(
      result => {
        if (!signal.aborted) setData(result);
      },
      () => {
        if (!signal.aborted) setData(null);
      },
    );
    return () => controller.abort();
  }, [propertyId, typeId, attempt]);
  const matches = query
    ? targets.filter(item => item.search.includes(query))
    : [];
  const items = matches.length ? matches : targets;
  return (
    <section aria-label="Checklist y activos" className={s.scope}>
      {data === undefined ? (
        <LoadingPanel>Cargando checklist…</LoadingPanel>
      ) : data === null ? (
        <>
          <p role="alert" className={s.notice}>
            No se pudo consultar la plantilla.{' '}
            <button
              type="button"
              onClick={() => {
                setData(undefined);
                retry(n => n + 1);
              }}>
              Reintentar
            </button>
          </p>
          <AssetCodes items={items} />
        </>
      ) : (
        <ChecklistDetail
          key={matches.length ? query : ''}
          data={data}
          items={items}
          total={targets.length}
        />
      )}
    </section>
  );
}
