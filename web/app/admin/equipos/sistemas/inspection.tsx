import { RequestStatus } from '@/components/ui/request-status';
import { SystemSchedule } from './system-schedule';
import { type VrfKind, vrfLabels, vrfKinds } from '@/lib/vrf-templates';
import { UnitTemplates } from './unit-templates';
import { InspectionWorkspace } from './inspection-workspace';
import c from './inspection.module.css';
import { TemplateForm } from '@/components/admin/checklist-property-template-editor';
import { VrfResult, type VrfEntry } from '@/components/admin/vrf-review';

import {
  Settings2,
  History,
  ChevronDown,
  Plus,
  CalendarDays,
  Clock3,
  ArrowUpRight,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { getSupabaseClient } from '@/lib/supabase-browser';
import s from './studio.module.css';

export type Unit = {
  ordinal?: number;
  id: string;
  code: string;
  out: boolean;
  place: string | null;
  questions: { id: string; text: string; weight: number }[];
};
export type Sheet = {
  principal: string | null;
  members: Unit[];
  version: string;
  reason: string | null;
  done: number;
  rule: {
    frequency: string;
    window_start: string;
    window_end: string;
    occurrences_per_day: number;
    period_start: string;
    period_end: string;
  };
  base: string | null;
  override: boolean;
  history: (VrfEntry & { id: string })[];
  typeId: string;
  building: string;
  hasTemplate: boolean;
  templates: Record<VrfKind, { version: number; questions: Unit['questions'] }>;
};
async function request(p: string, n: number, cmd: object) {
  const query = getSupabaseClient().rpc('gema_vrf_checklist', {
    p,
    n,
    cmd,
  });
  const { data, error } = await ('action' in cmd
    ? query
    : query.abortSignal(AbortSignal.timeout(25000)));
  if (error) throw new Error(error.message);
  return data as Sheet;
}

export function Inspection({
  code,
  focusUnit,
  settings,
  configure,
  site,
  num,
  admin,
}: {
  code: string;
  focusUnit: string;
  settings: boolean;
  configure: () => void;
  site: string;
  num: number;
  admin: boolean;
}) {
  const [template, showTemplate] = useState<VrfKind>();
  const [revision, refresh] = useState(0);
  const [sheet, set] = useState<Sheet>();
  const [busy, wait] = useState(false);
  const [error, fail] = useState('');
  const [info, say] = useState('');
  const [section, setSection] = useState<'settings' | 'history' | 'checklist'>(
    admin && settings ? 'settings' : 'checklist',
  );
  useEffect(() => {
    let live = true;
    request(site, num, {})
      .then(x => {
        if (live) {
          fail('');
          set(x);
        }
      })
      .catch(e => {
        if (live) fail(e.message);
      });
    return () => {
      live = false;
    };
  }, [site, num, revision]);
  if (!sheet)
    return (
      <div className={s.body}>
        {error ? (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 p-4">
            No se pudo cargar el checklist.
            <button
              className="rounded-lg border px-3 py-2"
              type="button"
              onClick={() => {
                fail('');
                refresh(x => x + 1);
              }}>
              Reintentar
            </button>
          </div>
        ) : (
          <RequestStatus centered>Cargando checklist…</RequestStatus>
        )}
      </div>
    );
  const { members, reason, rule, history, base, principal } = sheet;
  const needsTemplates =
    admin &&
    vrfKinds.some(
      kind =>
        members.some(m => m.out === (kind === 'condensador')) &&
        !sheet.templates[kind].questions.length,
    );
  const showWorkspace =
    members.length > 0 &&
    (!needsTemplates ||
      history.length > 0 ||
      members.some(m => m.questions.length > 0));
  const focused = members.find(m => m.id === focusUnit);
  if (template)
    return (
      <div className={c.templateEditor}>
        <TemplateForm
          key={template}
          vrfKind={template}
          vrfTemplate={sheet.templates[template]}
          propertyId={site}
          propertyLabel={sheet.building}
          equipamentoId={sheet.typeId}
          title={'VRV/VRF · ' + vrfLabels[template]}
          onClose={() => showTemplate(undefined)}
          onPublished={() => {
            set(undefined);
            fail('');
            say('Plantilla publicada · ' + vrfLabels[template]);
            refresh(x => x + 1);
            showTemplate(undefined);
          }}
        />
      </div>
    );
  const link = '/admin/inmuebles/' + site + '?tab=checklists&checklistSection=';
  const panel = section ?? 'checklist';
  const frequency = !principal
    ? 'Sistema incompleto'
    : rule.frequency
      ? rule.frequency.charAt(0) + rule.frequency.slice(1).toLowerCase()
      : 'Sin programación';
  const start = rule.window_start?.slice(0, 5);
  const end = rule.window_end?.slice(0, 5);
  const dateLabel = (date: string) =>
    new Date(date + 'T12:00:00Z').toLocaleDateString('es-PE', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'America/Lima',
    });
  const period =
    rule.period_end &&
    (rule.period_start && rule.period_start !== rule.period_end
      ? dateLabel(rule.period_start) + ' – ' + dateLabel(rule.period_end)
      : dateLabel(rule.period_end));
  const expected = rule.occurrences_per_day;
  async function run(action: 'schedule', values: object = {}) {
    if (!sheet || busy || !admin) return;
    wait(true);
    fail('');
    say('');
    try {
      set(await request(site, num, { ...values, action }));
      setSection('checklist');
      say('Configuración guardada');
    } catch (e) {
      fail(e instanceof Error ? e.message : 'No se pudo guardar');
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <div className={c.inspection}>
        <div className={c.toolbar}>
          <div className={c.when}>
            <div>
              <CalendarDays size={16} aria-hidden />
              <span>
                <strong>{frequency}</strong>
                {principal && period && <small>{period}</small>}
              </span>
            </div>
            {principal && start && end && (
              <div>
                <Clock3 size={15} aria-hidden />
                <span>
                  {start === '00:00' && end === '23:59'
                    ? 'Todo el día'
                    : start + ' – ' + end}
                </span>
              </div>
            )}
            {principal && period && expected > 0 && (
              <div className={c.period} data-done={sheet.done >= expected}>
                {expected === 1
                  ? sheet.done
                    ? 'Realizado'
                    : 'Pendiente'
                  : sheet.done + ' de ' + expected + ' registros'}
              </div>
            )}
          </div>
          <div className={c.controls}>
            {history.length > 0 && (
              <button
                aria-expanded={panel === 'history'}
                onClick={() =>
                  setSection(panel === 'history' ? 'checklist' : 'history')
                }>
                <History size={15} />
                Historial
                <ChevronDown size={13} />
              </button>
            )}
            {admin && (
              <button
                aria-expanded={panel === 'settings'}
                onClick={() =>
                  setSection(panel === 'settings' ? 'checklist' : 'settings')
                }>
                <Settings2 size={15} />
                Configuración
                <ChevronDown size={13} />
              </button>
            )}
          </div>
        </div>
        {focusUnit && !focused && (
          <div className={c.alert} role="alert">
            La unidad cambió de sistema. Actualiza el inventario.
          </div>
        )}
        {reason &&
          reason !== 'Periodo completado' &&
          !(
            frequency === 'Sin programación' &&
            reason === 'Sin programación activa'
          ) &&
          !(needsTemplates && reason.startsWith('Faltan preguntas')) && (
            <div className={c.alert}>{reason}</div>
          )}
        {needsTemplates && panel === 'checklist' && (
          <div className="p-4">
            <UnitTemplates
              sheet={sheet}
              edit={showTemplate}
              busy={busy}
              missingOnly
            />
          </div>
        )}
        {panel === 'settings' && admin && (
          <section className={s.review}>
            <div className={c.sectionHead}>
              <strong>Configuración del checklist</strong>
              <button onClick={() => setSection('checklist')}>
                Volver al checklist
              </button>
            </div>
            <div className={s.configBody}>
              <UnitTemplates
                sheet={sheet}
                edit={showTemplate}
                busy={busy}
                saved={(id, ids) => {
                  set(
                    previous =>
                      previous && {
                        ...previous,
                        members: previous.members.map(unit => {
                          if (unit.id !== id) return unit;
                          const kind = unit.out
                            ? 'condensador'
                            : 'evaporador_interior';
                          return {
                            ...unit,
                            questions: previous.templates[
                              kind
                            ].questions.filter(q => !ids.includes(q.id)),
                          };
                        }),
                      },
                  );
                  refresh(x => x + 1);
                }}
              />
              {principal && base && (
                <SystemSchedule
                  key={base + principal}
                  sheet={sheet}
                  site={site}
                  num={num}
                  code={code}
                  principal={principal}
                  updated={() => refresh(x => x + 1)}
                />
              )}
              {principal && !base && (
                <form
                  onSubmit={e => {
                    e.preventDefault();
                    run(
                      'schedule',
                      Object.fromEntries(new FormData(e.currentTarget)),
                    );
                  }}>
                  <strong>Programar todos los sistemas del inmueble</strong>
                  <div className={s.scheduleFields}>
                    <label>
                      Frecuencia
                      <select
                        aria-label="Frecuencia"
                        name="frequency"
                        defaultValue={rule.frequency || 'DIARIA'}>
                        {[
                          'Diaria',
                          'Interdiaria',
                          'Semanal',
                          'Quincenal',
                          'Mensual',
                        ].map(f => (
                          <option key={f} value={f.toUpperCase()}>
                            {f}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Inicio{' '}
                      <input
                        type="time"
                        required
                        name="start"
                        defaultValue={rule.window_start?.slice(0, 5) || '08:00'}
                      />
                    </label>
                    <label>
                      Fin{' '}
                      <input
                        type="time"
                        required
                        name="end"
                        defaultValue={rule.window_end?.slice(0, 5) || '18:00'}
                      />
                    </label>
                    <button className={s.primary} disabled={busy}>
                      Guardar horario
                    </button>
                  </div>
                </form>
              )}
              <div className={s.configLinks}>
                <button disabled={busy} onClick={configure}>
                  <Plus size={15} />
                  Gestionar activos
                </button>
                <a
                  href={
                    link +
                    'programaciones&tipoProgramado=' +
                    sheet.typeId +
                    '&sistema=' +
                    num
                  }
                  target="_blank"
                  rel="noopener noreferrer">
                  <CalendarDays size={14} />
                  Programaciones
                  <ArrowUpRight size={13} />
                </a>
              </div>
            </div>
          </section>
        )}
        {members.length === 0 && panel === 'checklist' && (
          <div className={c.alert}>Sin unidades asignadas</div>
        )}
        {showWorkspace && (
          <div hidden={panel !== 'checklist'}>
            <InspectionWorkspace
              sheet={sheet}
              focusUnit={focusUnit}
              site={site}
            />
          </div>
        )}
        {panel === 'history' && (
          <section className={c.history}>
            <div className={c.sectionHead}>
              <strong>Últimos registros</strong>
              <button onClick={() => setSection('checklist')}>
                Volver al checklist
              </button>
            </div>
            {history.map((h, i) => (
              <VrfResult
                entry={h}
                focus={focused}
                key={h.id}
                site={site}
                expanded={i === 0}
              />
            ))}
          </section>
        )}
      </div>
      {(busy || error || info) && (
        <footer className={c.footer}>
          <span role="status" data-error={!!error}>
            {error || (busy ? 'Guardando…' : info)}
          </span>
        </footer>
      )}
    </>
  );
}
