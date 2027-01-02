import { Plus, Trash2, ChevronUp, ChevronDown } from 'lucide-react';
import { componentQuestion } from '@/lib/checklist-components';
import ui from './checklist-edit.module.css';
import {
  makeQuestionDraft,
  type QuestionDraft,
} from '@/modules/checklists/domain/questions';
interface Props {
  reorder?: boolean;
  rows: QuestionDraft[];
  saving: boolean;
  change: (rows: QuestionDraft[]) => void;
}
export function QuestionEditor({ rows, saving, change, reorder }: Props) {
  function move(index: number, delta: number) {
    const next = rows.slice();
    const [item] = next.splice(index, 1);
    next.splice(index + delta, 0, item);
    change(next);
  }
  function updateQuestion(
    id: string,
    field: 'text' | 'percent',
    value: string,
  ) {
    change(rows.map(q => (q.id === id ? { ...q, [field]: value } : q)));
  }
  function removeQuestion(id: string) {
    change(rows.filter(q => q.id !== id));
  }
  return (
    <>
      {' '}
      <div className={ui.columns}>
        <span>
          {rows.length} {rows.length === 1 ? 'pregunta' : 'preguntas'}
        </span>
        <span>Peso</span>
      </div>
      <ol>
        {rows.map((q, index) => {
          const { title, prefix, text } = componentQuestion(q.text);
          return (
            <li key={q.id}>
              {reorder ? (
                <span className={ui.order}>
                  <button
                    type="button"
                    aria-label={'Subir pregunta ' + (index + 1)}
                    disabled={saving || !index}
                    onClick={() => move(index, -1)}>
                    <ChevronUp size={14} />
                  </button>
                  {index + 1}
                  <button
                    type="button"
                    aria-label={'Bajar pregunta ' + (index + 1)}
                    disabled={saving || index === rows.length - 1}
                    onClick={() => move(index, 1)}>
                    <ChevronDown size={14} />
                  </button>
                </span>
              ) : (
                <span>{index + 1}</span>
              )}
              <label className={ui.question}>
                {title && <small>{title}</small>}
                <span data-value={text}>
                  <textarea
                    rows={1}
                    aria-label={'Pregunta ' + (index + 1)}
                    placeholder="Escribe la pregunta"
                    value={text}
                    maxLength={Math.max(0, 1000 - prefix.length)}
                    disabled={saving}
                    onChange={e =>
                      updateQuestion(q.id, 'text', prefix + e.target.value)
                    }
                  />
                </span>
              </label>
              <label className={ui.percent}>
                <input
                  inputMode="decimal"
                  aria-label={'Peso (%) de la pregunta ' + (index + 1)}
                  value={q.percent}
                  disabled={saving}
                  onChange={e =>
                    updateQuestion(q.id, 'percent', e.target.value)
                  }
                />
                %
              </label>
              <button
                type="button"
                title="Quitar pregunta"
                aria-label={'Quitar pregunta ' + (index + 1)}
                disabled={saving || rows.length === 1}
                onClick={() => removeQuestion(q.id)}>
                <Trash2 size={16} />
              </button>
            </li>
          );
        })}
      </ol>
    </>
  );
}
export function AddQuestion({ rows, saving, change }: Props) {
  return (
    <button
      type="button"
      className="min-h-10 rounded-lg bg-white px-3 text-sm font-semibold text-emerald-800"
      disabled={saving || rows.length >= 200}
      onClick={event => {
        const question = makeQuestionDraft();
        const form = event.currentTarget.form;
        requestAnimationFrame(() =>
          form
            ?.querySelector<HTMLTextAreaElement>('li:last-child textarea')
            ?.focus(),
        );
        change([...rows, question]);
      }}>
      <Plus size={16} /> Agregar pregunta
    </button>
  );
}
