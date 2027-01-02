import { RequestStatus } from '@/components/ui/request-status';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Clock3, Pencil } from 'lucide-react';
import {
  AssetScheduleEditor,
  dayText,
} from '@/components/admin/asset-schedule-editor';
import { getAdminChecklistSchedule } from '@/services/admin/checklist.service';
import { useScheduleOverrides } from '@/hooks/admin/use-schedule-overrides';
import {
  revisionAt,
  hasChanges,
  effectiveRule,
} from '@/lib/checklist-schedule-override';
import { useLimaDay } from '@/hooks/use-checklist-report';
import { getSupabaseClient } from '@/lib/supabase-browser';
import { frequency } from '@/components/admin/checklist-review';
import type { AdminChecklistScheduleRow as Rule } from '@/types/admin';
import type { Sheet } from './inspection';
import c from './inspection.module.css';

export function SystemSchedule({
  site,
  num,
  code,
  sheet,
  principal,
  updated,
}: {
  site: string;
  num: number;
  code: string;
  sheet: Sheet;
  principal: string;
  updated: () => void;
}) {
  const [rule, setRule] = useState<Rule | null>();
  const [editing, edit] = useState(false);
  const [attempt, retry] = useState(0);
  const { history, refresh } = useScheduleOverrides(rule ? [rule] : []);
  const today = useLimaDay();
  const { typeId, building, base } = sheet;
  useEffect(() => {
    const ctrl = new AbortController();
    getAdminChecklistSchedule(
      getSupabaseClient(),
      site,
      typeId,
      ctrl.signal,
    ).then(
      data => {
        if (!ctrl.signal.aborted)
          setRule(
            data && data.id === base
              ? {
                  ...data,
                  propertyName: building,
                  equipmentName: 'Sistemas VRV/VRF',
                  systemName: '',
                  equipmentCount: 0,
                }
              : null,
          );
      },
      () => {
        if (!ctrl.signal.aborted) setRule(null);
      },
    );
    return () => ctrl.abort();
  }, [site, typeId, building, base, attempt]);
  if (rule === null || history === null)
    return (
      <div className={c.noticeSchedule} role="alert">
        No se pudo consultar el horario.
        <button
          onClick={() => {
            retry(n => n + 1);
            refresh();
            updated();
          }}>
          Reintentar
        </button>
      </div>
    );
  if (!rule || !history)
    return <RequestStatus>Cargando horario…</RequestStatus>;
  const revision = revisionAt(history, rule.id, principal, today);
  const current = effectiveRule(rule, revision);
  const custom = hasChanges(revision);
  const start = current.window_start.slice(0, 5),
    end = current.window_end.slice(0, 5);
  return (
    <div className={c.noticeSchedule}>
      <Clock3 size={17} />
      <div>
        <strong>
          {custom ? 'Horario propio del sistema' : 'Horario del inmueble'}
        </strong>
        <small>
          {frequency[current.frequency]} ·{' '}
          {start === '00:00' && end === '23:59'
            ? 'Todo el día'
            : start + ' – ' + end}{' '}
          · {dayText(current.work_days)}
        </small>
      </div>
      <button type="button" onClick={() => edit(true)}>
        <Pencil size={14} />
        {custom ? 'Editar excepción' : 'Ajustar horario'}
      </button>
      {editing &&
        createPortal(
          <AssetScheduleEditor
            rule={rule}
            revision={revision}
            asset={{
              id: principal,
              physicalId: principal,
              vrfNumber: num,
              code,
              location: null,
              detail: null,
              search: code,
            }}
            title="Sistemas VRV/VRF"
            onClose={reload => {
              edit(false);
              if (reload) {
                refresh();
                updated();
                retry(n => n + 1);
              }
            }}
          />,
          document.body,
        )}
    </div>
  );
}
