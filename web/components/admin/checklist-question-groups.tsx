import { RequestStatus } from '@/components/ui/request-status';
import { ChecklistQuestionField } from './checklist-question-field';
import {
  componentLabel,
  componentQuestion,
  SPLIT_TYPES,
} from '@/lib/checklist-components';
import type { AdminChecklistQuestionRow } from '@/types/admin';
import type { QuestionGroup } from '@/hooks/admin/use-admin-checklist';

import { ComponentPanels } from './checklist-component-picker';
import { AdminTableShell } from './admin-table-shell';

interface ChecklistQuestionGroupsProps {
  questions: AdminChecklistQuestionRow[];
  groups: QuestionGroup[];
  splitParentId?: string;
  expandedGroups: Record<string, boolean>;
  savingQuestionId: string | null;
  isLoading: boolean;
  onToggleGroup: (groupKey: string) => void;
  onUpdateQuestion: (
    questionId: string,
    patch: Partial<
      Pick<
        AdminChecklistQuestionRow,
        'pregunta' | 'orden' | 'activa' | 'ponderado'
      >
    >,
  ) => void;
  onSaveQuestion: (question: AdminChecklistQuestionRow) => void;
}

export function ChecklistQuestionGroups({
  questions,
  groups,
  splitParentId,
  expandedGroups,
  savingQuestionId,
  isLoading,
  onToggleGroup,
  onUpdateQuestion,
  onSaveQuestion,
}: ChecklistQuestionGroupsProps) {
  const components = splitParentId
    ? groups.filter(group => SPLIT_TYPES.includes(group.key))
    : [];
  const nested = components.length
    ? [
        ...components.map(group => ({
          id: group.key,
          label: componentLabel(group.equipmentName),
          group,
        })),
        ...groups
          .filter(group => group.key === splitParentId)
          .map(group => ({
            id: group.key,
            label: 'Sin subcomponentes',
            group,
          })),
      ]
    : [];
  const rows = groups.filter(
    group => !nested.some(item => item.id === group.key),
  );
  const renderGroup = (group: QuestionGroup, insideSplit = false) => {
    const Header = insideSplit ? 'div' : 'button';
    const expanded = insideSplit || expandedGroups[group.key] === true;
    const metrics = getGroupMetrics(group.questions);

    return (
      <section
        className="overflow-hidden rounded-[18px] border border-[#dfe8e5] bg-white"
        key={group.key}>
        <Header
          className="m-0 grid h-auto w-full cursor-pointer grid-cols-[minmax(0,1fr)_minmax(280px,420px)] items-center gap-4 rounded-none border-b border-[#e9efed] bg-gradient-to-br from-[#f7fbf7] to-[#effaf5] px-[18px] py-4 text-left text-inherit hover:from-[#effaf5] hover:to-[#e7f8ee] max-[900px]:grid-cols-1"
          type={insideSplit ? undefined : 'button'}
          onClick={insideSplit ? undefined : () => onToggleGroup(group.key)}
          aria-expanded={insideSplit ? undefined : expanded}>
          <div>
            <span className="mb-1.5 inline-block text-xs font-black uppercase tracking-[0.16em] text-emerald-800">
              {SPLIT_TYPES.includes(group.key)
                ? 'Subcomponente'
                : group.systemName}
            </span>
            <h3 className="m-0 text-[#0c1720]">
              {group.equipmentName}
              {/split/i.test(group.equipmentName) &&
                !SPLIT_TYPES.includes(group.key) &&
                group.questions.some(
                  q => componentQuestion(q.pregunta).title,
                ) &&
                ' · Sin subcomponentes'}
            </h3>
          </div>
          <div className="grid gap-2">
            <div className="flex items-center justify-between gap-3 text-sm font-black text-emerald-900">
              <span>Peso de las preguntas activas</span>
              <strong className="text-lg whitespace-nowrap">
                {formatWeight(metrics.activeWeight)} %
              </strong>
            </div>
            <div className="h-2.5 overflow-hidden rounded-full bg-white/90">
              <span
                className={`block h-full rounded-full ${
                  metrics.activeWeight > 100
                    ? 'bg-orange-500'
                    : 'bg-emerald-700'
                }`}
                style={{
                  width: `${Math.min(metrics.activeWeight, 100)}%`,
                }}
              />
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-slate-500">
              <span>{metrics.activeCount} activas</span>
              <span>{metrics.inactiveCount} inactivas</span>
              <span>{metrics.missingWeightCount} sin peso</span>
              {!insideSplit && <span>{expanded ? 'Ocultar' : 'Ver'}</span>}
            </div>
            <WeightHint metrics={metrics} />
          </div>
        </Header>

        {expanded ? (
          <div className="grid">
            {group.questions.map(question => (
              <article
                className="grid grid-cols-[54px_minmax(0,1fr)] gap-3 border-b border-slate-100 px-[18px] py-3.5 last:border-b-0 max-[640px]:grid-cols-1"
                key={question.id}>
                <div className="grid h-[38px] w-[38px] place-items-center rounded-xl bg-lime-200 font-black text-emerald-900 max-[640px]:w-full">
                  {question.orden ?? '-'}
                </div>
                <div>
                  <ChecklistQuestionField
                    label="Pregunta"
                    inputClass="min-h-10 rounded-[10px] border border-slate-300 px-3 text-sm text-slate-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
                    value={question.pregunta}
                    onChange={pregunta =>
                      onUpdateQuestion(question.id, { pregunta })
                    }
                  />
                  <div className="mt-3 flex flex-wrap items-end gap-2.5">
                    <label className="grid gap-1.5 text-sm font-semibold">
                      Orden
                      <input
                        className="m-0 h-9 w-[88px] rounded-[10px] border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
                        type="number"
                        min="1"
                        step="1"
                        value={String(question.orden ?? 1)}
                        onChange={event =>
                          onUpdateQuestion(question.id, {
                            orden: Number(event.target.value),
                          })
                        }
                      />
                    </label>
                    <label className="grid gap-1.5 text-sm font-semibold">
                      Peso (%)
                      <input
                        className="m-0 h-9 w-[120px] rounded-[10px] border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-sky-300 focus:ring-2 focus:ring-sky-300"
                        type="number"
                        min="0.01"
                        step="0.01"
                        value={String(question.ponderado ?? '')}
                        onChange={event =>
                          onUpdateQuestion(question.id, {
                            ponderado: event.target.value,
                          })
                        }
                      />
                    </label>
                    <label className="grid gap-1.5 text-sm font-semibold">
                      Visible para técnicos
                      <input
                        className="h-5 w-5 accent-emerald-700"
                        type="checkbox"
                        checked={question.activa === true}
                        onChange={event =>
                          onUpdateQuestion(question.id, {
                            activa: event.target.checked,
                          })
                        }
                      />
                    </label>
                    <span
                      className={`inline-flex h-9 items-center rounded-full px-2.5 text-xs font-extrabold ${
                        question.activa
                          ? 'bg-green-100 text-green-900'
                          : 'bg-slate-100 text-slate-600'
                      }`}>
                      {question.activa ? 'Visible en app' : 'Oculta en app'}
                    </span>
                    <button
                      className="m-0 h-[34px] w-auto rounded-[10px] bg-teal-100 px-3 text-[0.84rem] font-bold text-teal-950 hover:bg-teal-200 disabled:cursor-not-allowed disabled:opacity-60"
                      type="button"
                      disabled={
                        savingQuestionId === question.id ||
                        !componentQuestion(question.pregunta).text.trim()
                      }
                      onClick={() => onSaveQuestion(question)}>
                      {savingQuestionId === question.id
                        ? 'Guardando'
                        : 'Guardar'}
                    </button>
                    {savingQuestionId === question.id ? (
                      <small className="font-semibold text-slate-500">
                        Aplicando cambio...
                      </small>
                    ) : null}
                    {question.activa && !isValidWeight(question.ponderado) ? (
                      <small className="basis-full font-semibold text-red-700">
                        Ingresa un peso mayor al 0 %.
                      </small>
                    ) : null}
                  </div>
                </div>
              </article>
            ))}
          </div>
        ) : null}
      </section>
    );
  };
  return (
    <AdminTableShell
      summary={
        isLoading
          ? <RequestStatus>Cargando preguntas…</RequestStatus>
          : `${questions.length} preguntas en ${rows.length + Number(nested.length > 0)} grupos`
      }>
      {groups.length === 0 && !isLoading ? (
        <div className="grid min-h-[180px] place-items-center px-5 py-10 text-center text-slate-500">
          <div>
            <strong className="block text-lg text-[#0c1720]">
              Sin preguntas
            </strong>
            <p className="mb-0 mt-2">
              No hay preguntas para el activo seleccionado.
            </p>
          </div>
        </div>
      ) : null}

      <div className="grid gap-4 p-[18px]">
        {nested.length > 0 && (
          <details
            className="rounded-[18px] border border-[#dfe8e5] bg-white p-4"
            open={nested.some(item => expandedGroups[item.id])}>
            <summary className="cursor-pointer text-lg font-bold text-slate-900">
              Split
            </summary>
            <div className="mt-3 grid gap-3">
              <ComponentPanels items={nested}>
                {item => renderGroup(item.group, true)}
              </ComponentPanels>
            </div>
          </details>
        )}
        {rows.map(group => renderGroup(group))}
      </div>
    </AdminTableShell>
  );
}

interface GroupMetrics {
  activeWeight: number;
  activeCount: number;
  inactiveCount: number;
  missingWeightCount: number;
}

function getGroupMetrics(questions: AdminChecklistQuestionRow[]): GroupMetrics {
  const totals = questions.reduce<GroupMetrics>(
    (metrics, question) => {
      if (question.activa) {
        metrics.activeCount += 1;
        const weight = parseWeight(question.ponderado);

        if (weight === null) {
          metrics.missingWeightCount += 1;
        } else {
          metrics.activeWeight += weight;
        }
      } else {
        metrics.inactiveCount += 1;
      }

      return metrics;
    },
    {
      activeWeight: 0,
      activeCount: 0,
      inactiveCount: 0,
      missingWeightCount: 0,
    },
  );
  totals.activeWeight = Math.round(totals.activeWeight * 100) / 100;
  return totals;
}

function parseWeight(
  value: AdminChecklistQuestionRow['ponderado'],
): number | null {
  if (value === null || value === '') return null;

  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function isValidWeight(value: AdminChecklistQuestionRow['ponderado']) {
  const weight = parseWeight(value);
  return weight !== null && weight > 0;
}

function formatWeight(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

function WeightHint({ metrics }: { metrics: GroupMetrics }) {
  if (metrics.activeWeight > 100) {
    return (
      <small className="font-bold text-orange-700">
        Excede el 100 % en {formatWeight(metrics.activeWeight - 100)} %.
      </small>
    );
  }

  if (metrics.activeWeight < 100) {
    return (
      <small className="font-bold text-slate-500">
        Falta un {formatWeight(100 - metrics.activeWeight)} % para llegar al 100
        %.
      </small>
    );
  }

  return (
    <small className="font-bold text-emerald-800">
      Los pesos suman el 100 %.
    </small>
  );
}
