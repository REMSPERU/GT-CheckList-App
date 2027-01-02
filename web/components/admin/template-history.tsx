import { RequestStatus } from '@/components/ui/request-status';
import type { VrfKind } from '@/lib/vrf-templates';
import { useEffect, useState } from 'react';
import { FilterPicker } from './operation-subcategory-picker';
import { ArrowRight, ChevronDown, Copy } from 'lucide-react';
import { getSupabaseClient } from '@/lib/supabase-browser';
import type { WeightedQuestion } from './weighted-question-editor';
import ui from './checklist-edit.module.css';

interface Revision {
  version: number;
  created_at: string;
  questions: WeightedQuestion[];
}
const date = new Intl.DateTimeFormat('es-PE', {
  timeZone: 'America/Lima',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
function weight(q: WeightedQuestion) {
  return Number((q.weight * 100).toFixed(2)) + ' %';
}

interface Actions {
  restore: (rows: WeightedQuestion[]) => void;
  dirty: boolean;
  current: number;
}
type Item = WeightedQuestion & { number: number };
const numbered = (q: WeightedQuestion, index: number): Item => ({
  ...q,
  number: index + 1,
});

function QuestionLine({
  item,
  side,
  highlight,
}: {
  item: Item;
  side?: string;
  highlight?: boolean;
}) {
  return (
    <div className={ui.line} data-side={side}>
      {side && <small>{side}</small>}
      <span>{item.number}.</span>
      <span>{item.text}</span>
      <b data-highlight={highlight}>{weight(item)}</b>
    </div>
  );
}

function Comparison({ before, after }: { before?: Revision; after: Revision }) {
  const [expanded, setExpanded] = useState(false);
  const prior = before?.questions.map(numbered) ?? [];
  const next = after.questions.map(numbered);
  const old = new Map(prior.map(q => [q.id, q]));
  const present = new Set(next.map(q => q.id));
  const removed = prior.filter(q => !present.has(q.id));
  const added = next.filter(q => !old.has(q.id));
  const common = next.filter(q => old.has(q.id));
  // Inserting a question shifts later numbers without changing their relative order.
  const originalOrder = prior.filter(q => present.has(q.id));
  const unchanged: Item[] = [];
  const changes = common.flatMap((q, i) => {
    const prev = old.get(q.id)!;
    const textChange = prev.text !== q.text;
    const weightChange = prev.weight !== q.weight;
    const moved = originalOrder[i].id !== q.id && prev.number !== q.number;
    if (!textChange && !weightChange && !moved) {
      unchanged.push(q);
      return [];
    }
    return [{ prev, q, weightChange, moved, textChange }];
  });
  if (!before)
    return (
      <div className={ui.diff}>
        <h3>Primera publicación</h3>
        {next.map(q => (
          <QuestionLine item={q} key={q.id} />
        ))}
      </div>
    );
  const replaced = !common.length && !!prior.length && !!next.length;
  const summary = [
    changes.length &&
      (changes.length === 1
        ? '1 pregunta modificada'
        : changes.length + ' preguntas modificadas'),
    added.length && added.length + (added.length === 1 ? ' nueva' : ' nuevas'),
    removed.length &&
      removed.length + (removed.length === 1 ? ' retirada' : ' retiradas'),
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <div className={ui.diff}>
      <h3 role="status">
        {replaced
          ? 'Se reemplazaron todas las preguntas'
          : summary || 'Sin cambios en las preguntas'}
      </h3>
      {changes.map(({ prev, q, weightChange, moved, textChange }) => (
        <div key={q.id} className={ui.change}>
          {(changes.length > 1 || weightChange || moved) && (
            <div className={ui.field}>
              Pregunta {q.number} ·{' '}
              {[textChange && 'Texto', weightChange && 'Peso', moved && 'Orden']
                .filter(Boolean)
                .join(' · ')}
            </div>
          )}
          <div className={ui.pair}>
            <QuestionLine item={prev} side="Antes" highlight={weightChange} />
            <QuestionLine item={q} side="Después" highlight={weightChange} />
          </div>
        </div>
      ))}
      {(added.length > 0 || removed.length > 0) && (
        <div className={removed.length && added.length ? ui.pair : undefined}>
          {[removed, added].map(
            (items, index) =>
              items.length > 0 && (
                <div key={index}>
                  <div className={ui.field}>
                    {index ? 'Nuevas' : 'Retiradas'} · Versión{' '}
                    {index ? after.version : before.version}
                  </div>
                  {items.map(q => (
                    <QuestionLine item={q} key={q.id} />
                  ))}
                </div>
              ),
          )}
        </div>
      )}
      {unchanged.length > 0 && (
        <>
          <button
            type="button"
            className={ui.unchanged}
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}>
            <ChevronDown size={15} />
            {unchanged.length}{' '}
            {unchanged.length === 1
              ? 'pregunta sin cambios'
              : 'preguntas sin cambios'}
          </button>
          <div
            className={ui.disclosure}
            data-open={expanded}
            aria-hidden={!expanded}>
            <div>
              {unchanged.map(q => (
                <QuestionLine item={q} key={q.id} />
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function RevisionPicker({
  revision,
  options,
  label,
  onSelect,
  action,
  confirm,
  setConfirm,
}: {
  confirm: boolean;
  setConfirm: (confirmed: boolean) => void;
  revision: Revision;
  options: Revision[];
  label: string;
  onSelect: (version: number) => void;
  action: Actions;
}) {
  const name = (r: Revision) =>
    'Versión ' + r.version + (r.version === action.current ? ' · Vigente' : '');
  return (
    <div className={ui.version}>
      <div className={ui.versionTitle}>
        {options.length > 1 ? (
          <FilterPicker
            required
            className={ui.versionSelect}
            label={label}
            noun="versiones"
            allLabel="Elegir versión"
            options={options.map(r => ({
              key: String(r.version),
              name: name(r),
            }))}
            value={String(revision.version)}
            onChange={value => onSelect(Number(value))}
          />
        ) : (
          <b>{name(revision)}</b>
        )}
        {revision.version < action.current && !confirm && (
          <button
            type="button"
            className={ui.copy}
            aria-label={'Usar versión ' + revision.version + ' como borrador'}
            onClick={() =>
              action.dirty
                ? setConfirm(true)
                : action.restore(revision.questions)
            }>
            <Copy size={14} />
            Usar como borrador
          </button>
        )}
      </div>
      <div className={ui.published}>
        <time dateTime={revision.created_at}>
          {date.format(new Date(revision.created_at))}
        </time>{' '}
        · {revision.questions.length}{' '}
        {revision.questions.length === 1 ? 'pregunta' : 'preguntas'}
      </div>
      {confirm && (
        <div className={ui.confirm}>
          ¿Reemplazar el borrador con la versión {revision.version}?
          <button type="button" onClick={() => setConfirm(false)}>
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => action.restore(revision.questions)}>
            Reemplazar
          </button>
        </div>
      )}
    </div>
  );
}

function Revisions({ rows, action }: { rows: Revision[]; action: Actions }) {
  const [pending, setPending] = useState<Revision | null>(null);
  const [after, setAfter] = useState(rows[0]);
  const [before, setBefore] = useState<Revision | undefined>(rows[1]);
  const key = String(before?.version) + '-' + after.version;
  return (
    <>
      <div className={before ? ui.pair : undefined}>
        {before && (
          <RevisionPicker
            confirm={before === pending}
            setConfirm={v => setPending(v ? before : null)}
            label="Versión anterior"
            revision={before}
            options={rows.slice(1)}
            action={action}
            onSelect={v => {
              setPending(null);
              setBefore(rows.find(r => r.version === v));
              if (v >= after.version) setAfter(rows[0]);
            }}
          />
        )}
        {before && (
          <ArrowRight size={18} className={ui.direction} aria-hidden />
        )}
        <RevisionPicker
          confirm={after === pending}
          setConfirm={v => setPending(v ? after : null)}
          label="Versión posterior"
          revision={after}
          options={rows.slice(0, -1)}
          action={action}
          onSelect={v => {
            setPending(null);
            const index = rows.findIndex(r => r.version === v);
            setAfter(rows[index]);
            if (before && v <= before.version) setBefore(rows[index + 1]);
          }}
        />
      </div>
      <Comparison key={key} before={before} after={after} />
    </>
  );
}
export function TemplateHistory({
  vrfKind,
  propertyId,
  typeId,
  current,
  restore,
  dirty,
}: Actions & { propertyId: string; typeId: string; vrfKind?: VrfKind }) {
  const [rows, setRows] = useState<Revision[] | null>();
  useEffect(() => {
    const abort = new AbortController();
    async function load() {
      const query = getSupabaseClient()
        .from(
          vrfKind ? 'checklist_vrf_templates' : 'checklist_property_templates',
        )
        .select('version,created_at,questions')
        .eq('property_id', propertyId)
        .eq('equipamento_id', typeId);
      if (vrfKind) query.eq('kind', vrfKind);
      const { data, error } = await query
        .order('version', { ascending: false })
        .abortSignal(abort.signal)
        .returns<Revision[]>();
      if (!abort.signal.aborted) setRows(error ? null : data);
    }
    void load().catch(() => {
      if (!abort.signal.aborted) setRows(null);
    });
    return () => abort.abort();
  }, [propertyId, typeId, current, vrfKind]);
  return (
    <section className={ui.history} aria-label="Versiones publicadas">
      {rows === undefined ? (
        <RequestStatus>Cargando versiones…</RequestStatus>
      ) : !rows?.length ? (
        <p role="alert">No se pudo cargar el historial.</p>
      ) : (
        <Revisions rows={rows} action={{ current, dirty, restore }} />
      )}
    </section>
  );
}
