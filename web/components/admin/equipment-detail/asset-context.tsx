import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ChevronDown, ArrowUpRight } from 'lucide-react';
import { getSupabaseClient } from '@/lib/supabase-browser';
import { questionLabel, componentLabel } from '@/lib/checklist-components';
import { loadChecklistTemplate } from '@/services/admin/checklist-applicability.service';
import { applicableWeightPercentages } from '@/utils/checklist-score';
import type { AdminEquipmentDetailRow as Asset } from '@/types/admin';
import {
  readAssetActivity,
  JOURNAL_PAGE_SIZE,
  type AssetLink,
  type JournalPage,
} from '@/services/admin/asset-activity.service';
import s from './styles.module.css';

interface Target {
  id: string;
  id_equipamento: string;
  codigo: string | null;
  checklist_excluded_question_ids: string[];
}
interface Timing {
  frequency: string | null;
  window_start: string | null;
  window_end: string | null;
  work_days: number[] | null;
}
function weekdays(days: number[] | null) {
  if (!days?.length) return 'Calendario general';
  const labels = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
  const ordered = [...days].sort((a, b) => a - b);
  if (ordered.length === 7) return 'Todos los días';
  const names = ordered.map(d => labels[d - 1]);
  return names.length > 2 && ordered.at(-1)! - ordered[0] === ordered.length - 1
    ? names[0] + ' a ' + names.at(-1)
    : names.join(', ');
}
function schedule(base: Timing, override?: Timing) {
  const freq = override?.frequency ?? base.frequency;
  const start = override?.window_start ?? base.window_start;
  const end = override?.window_end ?? base.window_end;
  return [
    freq && freq[0] + freq.slice(1).toLowerCase(),
    weekdays(override?.work_days ?? base.work_days),
    start && end && start.slice(0, 5) + ' – ' + end.slice(0, 5),
  ]
    .filter(Boolean)
    .join(' · ');
}
export async function checklistChildren(id: string, signal: AbortSignal) {
  const db = getSupabaseClient();
  const children = await db
    .from('equipos')
    .select(
      'id,id_property,codigo,id_equipamento,checklist_excluded_question_ids,estatus,equipamentos(nombre)',
    )
    .eq('checklist_parent_id', id)
    .order('codigo')
    .abortSignal(signal);
  if (children.error) throw children.error;
  return children.data;
}

export function checklistTargets(
  asset: Asset,
  children: Awaited<ReturnType<typeof checklistChildren>>,
) {
  const linked = children.filter(
    x =>
      x.id_property === asset.id_property &&
      !['INACTIVO', 'DADO DE BAJA'].includes(x.estatus?.toUpperCase()),
  );
  const targets: (Target & { label: string })[] = linked.length
    ? linked.map(row => {
        const type = Array.isArray(row.equipamentos)
          ? row.equipamentos[0]
          : row.equipamentos;
        return {
          ...row,
          label: componentLabel(type?.nombre ?? row.codigo ?? 'Subcomponente'),
        };
      })
    : [
        {
          id: asset.id,
          id_equipamento: asset.id_equipamento!,
          codigo: asset.codigo,
          label: 'Checklist',
          checklist_excluded_question_ids: Array.isArray(
            asset.rawData.checklist_excluded_question_ids,
          )
            ? asset.rawData.checklist_excluded_question_ids
            : [],
        },
      ];
  return targets;
}
type Targets = ReturnType<typeof checklistTargets>;
async function plan(asset: Asset, targets: Targets, signal: AbortSignal) {
  const db = getSupabaseClient();
  const property = asset.id_property!;
  const date = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'America/Lima',
  }).format(new Date());

  const ids = targets.map(t => t.id);
  const types = [...new Set(targets.map(t => t.id_equipamento))];
  const [rules, changes, templates] = await Promise.all([
    db
      .from('checklist_schedules')
      .select(
        'id,equipo_id,equipamento_id,frequency,window_start,window_end,work_days,occurrences_per_day',
      )
      .eq('property_id', property)
      .in('equipamento_id', types)
      .eq('is_active', true)
      .or('start_date.is.null,start_date.lte.' + date)
      .or('end_date.is.null,end_date.gte.' + date)
      .order('start_date', { ascending: false, nullsFirst: false })
      .abortSignal(signal),
    db
      .from('current_checklist_schedule_overrides')
      .select(
        'schedule_id,equipo_id,frequency,window_start,window_end,work_days',
      )
      .in('equipo_id', ids)
      .abortSignal(signal),
    Promise.all(
      types.map(
        async type =>
          [
            type,
            (
              await loadChecklistTemplate(
                property,
                type,
                signal,
                type === asset.id_equipamento
                  ? asset.equipment_detail
                  : undefined,
              )
            ).questions,
          ] as const,
      ),
    ),
  ]);
  if (rules.error || changes.error) throw Error('Programación no disponible');
  const byType = new Map(templates);
  return targets.map(target => {
    const rulesOfType = rules.data.filter(
      r => r.equipamento_id === target.id_equipamento,
    );
    const base =
      rulesOfType.find(r => r.equipo_id === target.id) ??
      rulesOfType.find(r => !r.equipo_id);
    const change = changes.data.find(
      c => c.equipo_id === target.id && c.schedule_id === base?.id,
    );
    const questions = byType.get(target.id_equipamento) ?? [];
    const excluded = new Set(target.checklist_excluded_question_ids);
    const active = questions.filter(q => !excluded.has(q.id));
    const weights = applicableWeightPercentages(active);
    const times =
      base && base.occurrences_per_day > 1
        ? ' · ' + base.occurrences_per_day + ' veces'
        : '';
    return {
      target,
      child: target.id !== asset.id,
      summary: base
        ? schedule(base, change) + times
        : 'Sin programación vigente',
      custom: !!change || !!base?.equipo_id,
      questions,
      excluded,
      weights,
      count: active.length,
    };
  });
}
export function ChecklistPlan({
  asset,
  targets,
}: {
  asset: Asset;
  targets: Targets | null;
}) {
  const [rows, set] = useState<Awaited<ReturnType<typeof plan>>>();
  const [failed, error] = useState(false);
  useEffect(() => {
    const ctrl = new AbortController();
    if (!targets) return;
    plan(asset, targets, ctrl.signal)
      .then(data => {
        if (!ctrl.signal.aborted) set(data);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) error(true);
      });
    return () => ctrl.abort();
  }, [asset, targets]);
  if (failed || !targets)
    return <p className={s.empty}>No se pudo consultar la programación.</p>;
  if (!rows) return null;
  const parts = rows.some(r => r.child);
  if (
    !parts &&
    rows.every(
      r => !r.questions.length && r.summary === 'Sin programación vigente',
    )
  )
    return null;
  return (
    <section className={s.plan}>
      <h2>
        {parts
          ? 'Programación por subcomponente'
          : 'Programación del checklist'}
      </h2>
      {rows.map(
        ({
          target,
          child,
          summary,
          custom,
          questions,
          count,
          weights,
          excluded,
        }) => (
          <details key={target.id}>
            <summary>
              <span>
                {child && <b>{target.label}</b>}
                {summary}
                {custom && <small>Programación por activo</small>}
              </span>
              <span>
                {questions.length === 0
                  ? 'Sin preguntas'
                  : count === questions.length
                    ? count === 1
                      ? '1 pregunta'
                      : count + ' preguntas'
                    : count + ' de ' + questions.length + ' aplican'}{' '}
                <ChevronDown size={15} />
              </span>
            </summary>
            {questions.map(q => (
              <div
                className={s.question}
                data-excluded={excluded.has(q.id)}
                key={q.id}>
                <span>{questionLabel(q.text)}</span>
                <b>
                  {excluded.has(q.id)
                    ? 'No aplica'
                    : weights.has(q.id)
                      ? weights.get(q.id) + ' %'
                      : '—'}
                </b>
              </div>
            ))}
          </details>
        ),
      )}
    </section>
  );
}

export function useAssetMovement(
  id: string,
  admin: boolean,
  historyOpen: boolean,
  revision: number,
) {
  const [result, show] = useState<{
    id: string;
    revision: number;
    historyOpen: boolean;
    link: AssetLink | null;
    journal: JournalPage | null;
  }>();
  useEffect(() => {
    if (!admin) return;
    const controller = new AbortController();
    readAssetActivity(
      id,
      historyOpen ? { asset: id, offset: 0, size: JOURNAL_PAGE_SIZE } : null,
      controller.signal,
    )
      .then(value => {
        if (!controller.signal.aborted)
          show({ id, revision, historyOpen, ...value });
      })
      .catch(() => {
        if (!controller.signal.aborted)
          show({ id, revision, historyOpen, link: null, journal: null });
      });
    return () => controller.abort();
  }, [id, admin, historyOpen, revision]);
  return admin &&
    result?.id === id &&
    result.revision === revision &&
    result.historyOpen === historyOpen
    ? result
    : undefined;
}

export function RelatedAsset({
  asset,
  event,
}: {
  asset: Asset;
  event: AssetLink | null;
}) {
  const parent = asset.rawData.checklist_parent_id;
  const scheduled = event?.action === 'Baja programada';
  if (!scheduled && !event?.replacement && !parent) return null;
  return (
    <div className={s.related}>
      {scheduled && (
        <span>
          Baja programada · {event.date.split('-').reverse().join('/')}
        </span>
      )}
      {event?.replacement && (
        <Link href={'/admin/equipos/' + event.replacement}>
          {scheduled ? 'Reemplazo previsto' : 'Reemplazado por'} · {event.code}{' '}
          <ArrowUpRight size={14} />
        </Link>
      )}
      {typeof parent === 'string' && (
        <Link href={'/admin/equipos/' + parent}>
          Ver activo principal <ArrowUpRight size={14} />
        </Link>
      )}
    </div>
  );
}
