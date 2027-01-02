import { RequestStatus } from '@/components/ui/request-status';
import { propertyChecklistResponseHref } from '@/lib/property-checklist-routes';
import { ViewChecklistLink } from '@/components/admin/view-checklist-link';
import { useState, useEffect } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Check,
  CircleAlert,
  ArrowLeft,
  ArrowUpRight,
} from 'lucide-react';
import { formatUbicacion } from '@/lib/ubicacion';
import { Unit as UnitIcon } from './units';
import { unitLabel } from './identity';
import type { Sheet, Unit } from './inspection';
import { OperabilityRing } from '@/components/admin/property-summary';
import { percent } from '@/components/admin/property-metrics';
import { getSupabaseClient } from '@/lib/supabase-browser';
import { applicableWeightPercentages } from '@/utils/checklist-score';
import c from './inspection.module.css';

const location = (m: Unit) => formatUbicacion(m.place) || 'Sin ubicación';

type Entry = Sheet['history'][number];
type Reading = Entry['units'][number];
type Evidence = {
  id: string;
  equipo_id: string;
  items:
    | { pregunta: string; status_ok: boolean; observacion?: string | null }[]
    | null;
  note: string | null;
};

function state(row?: Reading) {
  if (!row) return 'missing';
  if (row.status === 'inoperativo' || row.status === 'stand_by')
    return row.status;
  return row.bad ? 'observed' : 'operativo';
}
const labels = {
  operativo: 'Operativo',
  observed: 'Operativo con observaciones',
  stand_by: 'Stand by',
  inoperativo: 'Inoperativo',
  missing: 'Sin resultado',
} as const;

async function readEvidence(entry: Entry, signal: AbortSignal) {
  const rows = new Map<string, Evidence>();
  // Los registros antiguos guardaban el código de entonces, sin el ID del activo.
  for (let i = 0; i < entry.units.length; i += 60) {
    const batch = entry.units.slice(i, i + 60);
    const { data, error } = await getSupabaseClient()
      .from('checklist_response')
      .select(
        'id,equipo_id,items:respuestas_json->respuestas,note:respuestas_json->resumen->>comentario_operatividad',
      )
      .in(
        'id',
        batch.map(u => u.id),
      )
      .abortSignal(signal)
      .returns<Evidence[]>();
    if (error) throw error;
    for (const row of data ?? []) rows.set(row.id, row);
  }
  return rows;
}

function Questions({
  unit,
  custom,
  expanded,
}: {
  unit: Unit;
  custom: boolean;
  expanded: boolean;
}) {
  const weights = applicableWeightPercentages(unit.questions);
  return (
    <details className={c.questions} open={expanded}>
      <summary>
        <ChevronRight size={15} />
        Preguntas vigentes <span>{unit.questions.length}</span>
      </summary>
      <small>
        Plantilla VRV {custom ? 'del inmueble' : 'general'} · {unitLabel(unit)}
      </small>
      <ol>
        {unit.questions.map(q => (
          <li key={q.id}>
            <div>
              {q.text}
              <b>{percent(weights.get(q.id))}</b>
            </div>
          </li>
        ))}
      </ol>
      {!unit.questions.length && <span>Sin preguntas aplicables</span>}
    </details>
  );
}

function stamp(value: string) {
  return new Date(value).toLocaleString('es-PE', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'America/Lima',
  });
}

export function InspectionWorkspace({
  sheet,
  focusUnit,
  site,
}: {
  sheet: Sheet;
  focusUnit: string;
  site: string;
}) {
  const { members, principal } = sheet;
  const latest = sheet.history[0];
  const [selection, select] = useState(focusUnit);
  const current = members.find(m => m.id === selection);
  const [snapshot, setSnapshot] = useState<{
    id: string;
    data: Map<string, Evidence> | null;
  }>();
  const evidence =
    snapshot && snapshot.id === latest?.id ? snapshot.data : undefined;
  useEffect(() => {
    if (!latest) return;
    const controller = new AbortController();
    const { signal } = controller;
    readEvidence(latest, signal)
      .then(data => {
        if (!signal.aborted) setSnapshot({ id: latest.id, data });
      })
      .catch(() => {
        if (!signal.aborted) setSnapshot({ id: latest.id, data: null });
      });
    return () => controller.abort();
  }, [latest]);
  const currentById = new Map(members.map(m => [m.id, m]));
  const results = new Map<string, Reading>();
  const prior = (row: Reading) => row.asset ?? evidence?.get(row.id)?.equipo_id;
  for (const row of latest?.units ?? []) {
    const id = prior(row);
    if (id) results.set(id, row);
  }
  const row = current && results.get(current.id);
  const detail = row && evidence?.get(row.id);
  const issues =
    latest?.units.filter(a => a.status === 'inoperativo' || a.bad > 0) ?? [];
  const index = current ? members.indexOf(current) : -1;
  const href = (id: string) =>
    current
      ? propertyChecklistResponseHref(
          site,
          id,
          '/admin/equipos/sistemas?propertyId=' +
            site +
            '&checklist=unidad&unidad=' +
            current.id,
        )
      : '/admin/inmuebles/' + site + '/checklists/' + id;
  const loading = latest && evidence === undefined;
  const groups = [true, false].map(out => {
    const items = members.filter(m => m.out === out);
    const floors = new Map<string, Unit[]>();
    for (const unit of items) {
      const name = location(unit);
      const group = floors.get(name) ?? [];
      group.push(unit);
      floors.set(name, group);
    }
    return {
      out,
      items,
      rows: Array.from(floors).sort(([a], [b]) =>
        a.localeCompare(b, 'es', { numeric: true }),
      ),
    };
  });
  const suffixes = new Map<string, number>();
  for (const m of members) {
    const suffix = m.code.split('-').at(-1) || '';
    const key = String(m.out) + suffix;
    suffixes.set(key, (suffixes.get(key) ?? 0) + 1);
  }
  function shortCode(m: Unit) {
    const suffix = m.code.split('-').at(-1);
    return suffix &&
      /-VRV-(COND|EVA)-\d+$/.test(m.code) &&
      suffixes.get(String(m.out) + suffix) === 1
      ? suffix
      : m.code.replace(/^.+-VRV-/, '');
  }
  const total = members.length;
  return (
    <div className={c.work}>
      <div className={c.navigator}>
        <div className={c.progress}>
          <strong>Unidades del sistema</strong>
          <b>{total}</b>
        </div>
        {groups.map(
          ({ out, items, rows }) =>
            items.length > 0 && (
              <section key={String(out)}>
                <h3>
                  <UnitIcon outside={out} />
                  {out ? 'Condensadores' : 'Evaporadores'}{' '}
                  <span>{items.length}</span>
                </h3>
                {rows.map(([floor, units]) => (
                  <div className={c.floor} key={floor}>
                    <span>{floor}</span>
                    <div>
                      {units.map(m => {
                        const result = results.get(m.id);
                        const status = state(result);
                        const title = [
                          m.code,
                          location(m),
                          loading && !result ? '' : labels[status],
                        ]
                          .filter(Boolean)
                          .join(' · ');
                        return (
                          <button
                            key={m.id}
                            data-state={status}
                            aria-label={title}
                            title={title}
                            aria-current={
                              m.id === current?.id ? 'true' : undefined
                            }
                            onClick={() => select(m.id)}>
                            {shortCode(m)}
                            {(status === 'observed' ||
                              status === 'inoperativo') && (
                              <CircleAlert size={11} aria-hidden />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </section>
            ),
        )}
      </div>
      {!current ? (
        <div className={c.sheet} key="summary">
          {latest ? (
            <>
              <div className={c.overview}>
                <OperabilityRing value={latest.score} large />
                <div>
                  <strong>Operatividad del último checklist</strong>
                  <span>
                    {stamp(latest.submitted)} · {latest.units.length}{' '}
                    {latest.units.length === 1 ? 'unidad' : 'unidades'}
                  </span>
                </div>
              </div>
              <div className={c.issues}>
                <div className={c.issueTitle}>
                  <strong>Por revisar</strong>
                  <span>{issues.length}</span>
                </div>
                {!issues.length && (
                  <span>Sin observaciones ni unidades inoperativas.</span>
                )}
                {loading && issues.length > 0 && (
                  <RequestStatus>Consultando observaciones…</RequestStatus>
                )}
                {!loading &&
                  issues.map(item => {
                    const unit = currentById.get(prior(item) ?? '');
                    const info = evidence?.get(item.id);
                    const observation = info?.items?.find(
                      a => a.status_ok === false,
                    );
                    const description =
                      item.status === 'inoperativo'
                        ? info?.note || 'Inoperativo'
                        : observation?.observacion ||
                          observation?.pregunta ||
                          labels.observed;
                    const content = (
                      <>
                        <div>
                          <b>{unit?.code ?? item.code}</b>
                          {unit && <span>{location(unit)}</span>}
                          <div>{description}</div>
                        </div>
                        <strong data-state={state(item)}>
                          {percent(item.percent)}
                        </strong>
                        {unit ? (
                          <ChevronRight size={16} />
                        ) : (
                          <ArrowUpRight size={16} />
                        )}
                      </>
                    );
                    return unit ? (
                      <button key={item.id} onClick={() => select(unit.id)}>
                        {content}
                      </button>
                    ) : (
                      <a key={item.id} href={href(item.id)}>
                        {content}
                      </a>
                    );
                  })}
              </div>
              {evidence === null && (
                <span role="alert">
                  No se pudo cargar el detalle de las respuestas.
                </span>
              )}
            </>
          ) : (
            <div className={c.empty}>
              <strong>Sin checklists registrados</strong>
              <span>
                Selecciona una unidad para consultar sus preguntas vigentes.
              </span>
            </div>
          )}
        </div>
      ) : (
        <div className={c.sheet} key={current.id}>
          <div className={c.returnLine}>
            <button onClick={() => select('')}>
              <ArrowLeft size={14} />
              Resumen
            </button>
            <div className={c.step}>
              <button
                aria-label="Unidad anterior"
                disabled={!index}
                onClick={() => select(members[index - 1].id)}>
                <ChevronLeft size={16} />
              </button>
              <span>
                {index + 1} / {total}
              </span>
              <button
                aria-label="Unidad siguiente"
                disabled={index === total - 1}
                onClick={() => select(members[index + 1].id)}>
                <ChevronRight size={16} />
              </button>
            </div>
          </div>
          <div className={c.caption}>
            <div>
              <h3>{current.code}</h3>
              <span>
                {unitLabel(current)}
                {current.id === principal && groups[0].items.length > 1
                  ? ' principal'
                  : ''}{' '}
                · {location(current)}
              </span>
            </div>
            {row && (
              <strong data-state={state(row)}>{percent(row.percent)}</strong>
            )}
          </div>
          {row && latest ? (
            <>
              <div className={c.reading}>
                <strong data-state={state(row)}>{labels[state(row)]}</strong>
                <span>{stamp(latest.submitted)}</span>
              </div>
              {row.status === 'inoperativo' && detail?.note && (
                <div className={c.note}>{detail.note}</div>
              )}
              {row.status === 'operativo' &&
                detail?.items?.map((item, i) => (
                  <div className={c.line} key={i}>
                    {item.status_ok ? (
                      <Check size={16} />
                    ) : (
                      <CircleAlert size={15} />
                    )}
                    <div>
                      {item.pregunta}
                      {!item.status_ok && item.observacion && (
                        <div className={c.note}>{item.observacion}</div>
                      )}
                    </div>
                  </div>
                ))}
              <div className={c.response}>
                <ViewChecklistLink href={href(row.id)} />
                {row.code && row.code !== current.code && (
                  <small>Código al registrar · {row.code}</small>
                )}
              </div>
            </>
          ) : (
            <span className={c.noResult}>
              {loading
                ? <RequestStatus>Cargando resultado…</RequestStatus>
                : evidence === null
                  ? 'No se pudo comprobar la última revisión.'
                  : latest
                    ? 'Sin resultado en el último checklist del sistema.'
                    : 'Sin checklists registrados.'}
            </span>
          )}
          <Questions
            unit={current}
            custom={
              !!sheet.templates[
                current.out ? 'condensador' : 'evaporador_interior'
              ].version || sheet.hasTemplate
            }
            expanded={!row && !loading}
          />
        </div>
      )}
    </div>
  );
}
