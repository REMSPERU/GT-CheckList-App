import { useState } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  ChevronDown,
  Clock3,
  Pencil,
  TriangleAlert,
  ArrowUpRight,
} from 'lucide-react';
import {
  effectiveRule,
  revisionAt,
  hasChanges,
  type ScheduleHistory,
} from '@/lib/checklist-schedule-override';
import { formatUbicacion } from '@/lib/ubicacion';
import type { AdminChecklistScheduleRow as Rule } from '@/types/admin';
import { systemReference } from '@/app/admin/equipos/sistemas/identity';
import { dayText, useAssetSchedules } from './asset-schedule-editor';
import { frequency } from './checklist-review';
import type { ScheduleTarget } from './schedule-checklist-scope';
import s from './vrf-schedules.module.css';

export interface VrfSystem {
  num: number;
  prefix: string;
  lead: string | null;
  units: { code: string; place: string | null; out: boolean }[];
}
export function systemCode(system: VrfSystem) {
  return systemReference(system.prefix, String(system.num));
}
function breakdown(system: VrfSystem) {
  const out = system.units.filter(u => u.out).length;
  const inside = system.units.length - out;
  return (
    [
      out && (out === 1 ? '1 condensador' : out + ' condensadores'),
      inside && (inside === 1 ? '1 evaporador' : inside + ' evaporadores'),
    ]
      .filter(Boolean)
      .join(' · ') || 'Sin unidades'
  );
}
function missing(system: VrfSystem) {
  if (!system.units.length) return 'Sin unidades';
  if (!system.units.some(u => u.out)) return 'Falta el condensador';
  if (!system.units.some(u => !u.out)) return 'Sin evaporadores';
  return 'Falta definir el principal';
}
function Units({ system, site }: { system: VrfSystem; site: string }) {
  const groups = new Map<string, string[]>();
  for (const u of system.units) {
    const label =
      (u.out ? 'Condensador' : 'Evaporador') + ' · ' + formatUbicacion(u.place);
    const codes = groups.get(label) ?? [];
    codes.push(u.code);
    groups.set(label, codes);
  }
  return (
    <div className={s.units}>
      {[...groups].map(([name, codes]) => (
        <div key={name}>
          <span>{name}</span>
          <div>
            {codes.map(code => (
              <b title={code} key={code}>
                {code.match(/-VRV-(?:EVA|COND)-(\d+)$/)?.[1] ?? code}
              </b>
            ))}
          </div>
        </div>
      ))}
      <a
        href={
          '/admin/equipos/sistemas?propertyId=' +
          site +
          '&sistema=' +
          system.num
        }
        target="_blank"
        rel="noopener noreferrer">
        Ver sistema <ArrowUpRight size={14} />
      </a>
    </div>
  );
}
export function VrfSchedules({
  systems,
  rule,
  history,
  today,
  targets,
  query,
}: {
  systems: VrfSystem[];
  rule: Rule;
  history: ScheduleHistory;
  today: string;
  targets: ScheduleTarget[];
  query: string;
}) {
  const params = useSearchParams();
  const focus = Number(params.get('sistema'));
  const [expanded, expand] = useState<number | null>(focus || null);
  const editor = useAssetSchedules();
  const byId = new Map(targets.map(t => [t.id, t]));
  const filtered = query
    ? systems.filter(system => systemSearch(system).includes(query))
    : [];
  const rows = [...(filtered.length ? filtered : systems)].sort(
    (a, b) =>
      Number(b.num === focus) - Number(a.num === focus) ||
      Number(!a.lead) - Number(!b.lead) ||
      a.num - b.num,
  );
  return (
    <section className={s.scope}>
      <div className={s.heading}>
        <h3>Horario por sistema</h3>
        {filtered.length > 0 ? (
          <small>
            {filtered.length === 1
              ? '1 resultado'
              : filtered.length + ' resultados'}
          </small>
        ) : null}
      </div>
      {rows.map(system => {
        const target = system.lead ? byId.get(system.lead) : undefined;
        const revision = target
          ? revisionAt(history, rule.id, target.id, today)
          : undefined;
        const custom = hasChanges(revision);
        const current = effectiveRule(rule, revision);
        const start = current.window_start.slice(0, 5),
          end = current.window_end.slice(0, 5);
        const code = systemCode(system);
        const open = expanded === system.num;
        return (
          <div key={system.num} className={s.system} data-open={open}>
            <div className={s.row}>
              <button
                className={s.ident}
                type="button"
                aria-expanded={open}
                onClick={() => expand(open ? null : system.num)}>
                <ChevronDown size={15} />
                <span>
                  <strong>{code}</strong>
                  <small>{breakdown(system)}</small>
                </span>
              </button>
              {target ? (
                <>
                  <div className={s.when}>
                    <strong>
                      {frequency[current.frequency]} ·{' '}
                      {start === '00:00' && end === '23:59'
                        ? 'Todo el día'
                        : start + ' – ' + end}
                    </strong>
                    <small>
                      {custom ? dayText(current.work_days) : 'Del inmueble'}
                    </small>
                  </div>
                  <button
                    className={s.change}
                    type="button"
                    data-custom={custom}
                    aria-label={'Ajustar horario de ' + code}
                    onClick={() => editor?.open(target)}>
                    {custom ? <Pencil size={14} /> : <Clock3 size={14} />}
                    {custom ? 'Editar excepción' : 'Ajustar horario'}
                  </button>
                </>
              ) : (
                <div className={s.warn}>
                  <TriangleAlert size={14} />
                  {missing(system)}
                </div>
              )}
            </div>
            {open && <Units system={system} site={rule.property_id} />}
          </div>
        );
      })}
      {!systems.length && <p>Sin sistemas en este inmueble.</p>}
    </section>
  );
}
export const systemSearch = (system: VrfSystem) =>
  [systemCode(system), ...system.units.map(u => u.code)]
    .join(' ')
    .toLowerCase();
