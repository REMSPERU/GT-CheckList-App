import { RequestStatus } from '@/components/ui/request-status';
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowUpRight, ChevronDown } from 'lucide-react';
import { getSupabaseClient } from '@/lib/supabase-browser';
import { type SystemSlot } from '@/lib/checklist-overview';
import { complianceStatuses } from '@/services/admin/checklist-compliance.service';
import { vrfInventoryHref } from '@/lib/property-checklist-routes';
import { VrfUnits, type VrfEntry } from './vrf-review';
import { Pager } from './checklist-review';
import s from './vrf-compliance.module.css';

const stamp = new Intl.DateTimeFormat('es-PE', {
  timeZone: 'America/Lima',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const day = new Intl.DateTimeFormat('es-PE', {
  timeZone: 'UTC',
  day: 'numeric',
  month: 'short',
});
function Submission({
  site,
  response,
  origin,
}: {
  site: string;
  response: string;
  origin: string;
}) {
  const [entry, setEntry] = useState<VrfEntry | null>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    getSupabaseClient()
      .rpc('gema_vrf_compliance_entry', {
        p_property: site,
        p_response: response,
      })
      .abortSignal(controller.signal)
      .then(({ data, error }) => {
        if (!controller.signal.aborted) setEntry(error || !data ? null : data);
      });
    return () => controller.abort();
  }, [site, response, attempt]);
  if (entry === undefined)
    return <RequestStatus>Cargando respuestas…</RequestStatus>;
  if (!entry)
    return (
      <button
        type="button"
        onClick={() => {
          setEntry(undefined);
          retry(n => n + 1);
        }}>
        No se pudieron cargar las respuestas. Reintentar
      </button>
    );
  return <VrfUnits site={site} entry={entry} origin={origin} />;
}

export function VrfComplianceRows({
  site,
  rows,
  focus,
  origin,
}: {
  site: string;
  rows: SystemSlot[];
  focus: number;
  origin: string;
}) {
  const params = useSearchParams();
  const target = params.get('registro');
  const [opened, select] = useState<string | null>(target);
  const marker = useRef<HTMLDivElement>(null);
  const list = [...rows].sort(
    (a, b) =>
      Number(!!target && b.response === target) -
        Number(!!target && a.response === target) ||
      Number(b.num === focus) - Number(a.num === focus) ||
      b.period_start.localeCompare(a.period_start) ||
      a.num - b.num ||
      a.seq - b.seq,
  );
  const [page, go] = useState(1);
  const size = 6;
  const current = Math.min(page, Math.ceil(list.length / size));
  const multiple = list.some(
    item => item.period_start !== list[0].period_start,
  );
  useEffect(() => {
    if (focus && marker.current)
      marker.current.scrollIntoView({ block: 'center' });
  }, [focus, target]);
  return (
    <section className={s.list} aria-label="Cumplimiento por sistema">
      {list.slice((current - 1) * size, current * size).map(item => {
        const { response, status, submitted, num, code } = item;
        const expanded = !!response && opened === response;
        const href = vrfInventoryHref(site, item);
        const counts = [
          item.outside &&
            item.outside +
              ' ' +
              (item.outside === 1 ? 'condensador' : 'condensadores'),
          item.inside &&
            item.inside +
              ' ' +
              (item.inside === 1 ? 'evaporador' : 'evaporadores'),
        ]
          .filter(Boolean)
          .join(' · ');
        const label = [
          multiple && day.format(new Date(item.period_start)),
          item.seq > 1 && 'N.º ' + item.seq,
          counts,
        ]
          .filter(Boolean)
          .join(' · ');
        const back = new URLSearchParams(origin.split('?')[1]);
        back.set('sistema', String(num));
        if (response) back.set('registro', response);
        return (
          <div
            key={[item.period_start, num, item.seq].join('/')}
            ref={
              num === focus && (target ? response === target : item === list[0])
                ? marker
                : null
            }
            className={s.entry}
            data-open={expanded}>
            <div className={s.row}>
              <div>
                {href ? (
                  <Link href={href} prefetch={false} title="Ver sistema">
                    {code}
                    <ArrowUpRight size={13} aria-hidden />
                  </Link>
                ) : (
                  <strong>{code}</strong>
                )}
                {label && <small>{label}</small>}
              </div>
              <div className={s.info} data-status={status}>
                <b>{complianceStatuses[status]}</b>
                <small>
                  {submitted
                    ? 'Registro · ' + stamp.format(new Date(submitted))
                    : 'Límite · ' +
                      (item.period_start !== item.deadline.slice(0, 10)
                        ? day.format(new Date(item.deadline.slice(0, 10))) +
                          ' · '
                        : '') +
                      item.deadline.slice(11, 16)}
                </small>
              </div>
              {response && (
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() => select(expanded ? null : response)}>
                  {expanded ? 'Ocultar' : 'Ver checklist'}
                  <ChevronDown size={14} aria-hidden />
                </button>
              )}
            </div>
            {expanded && (
              <div className={s.preview}>
                <Submission
                  site={site}
                  response={response}
                  origin={origin.split('?')[0] + '?' + back.toString()}
                />
              </div>
            )}
          </div>
        );
      })}
      {list.length > size && (
        <Pager count={list.length} page={current} go={go} size={size} />
      )}
    </section>
  );
}
