import type { AdminChecklistResponseRow } from '@/types/admin';
import { getChecklistWeightedScore } from '@/utils/checklist-score';

export function responseOutcome(row: AdminChecklistResponseRow) {
  const { percent: score } = getChecklistWeightedScore(row);
  if (score === null)
    return { tone: 'none', label: 'Sin evaluación', score } as const;
  if (row.estado_operatividad === 'inoperativo')
    return { tone: 'down', label: 'Inoperativo', score } as const;
  if (row.estado_operatividad === 'stand_by')
    return { tone: 'reserve', label: 'Stand by', score } as const;
  if ((row.total_observed ?? 0) > 0)
    return {
      tone: 'observed',
      label: 'Operativo con observaciones',
      score,
    } as const;
  return { tone: 'normal', label: 'Operativo', score } as const;
}

/** Older clients copied a single asset comment to every question.
 * An empty string means only the status was repeated, with no additional reason.
 */
export function sharedResponseReason(row: AdminChecklistResponseRow) {
  const { answers, estado_operatividad: status } = row;
  if (status !== 'inoperativo' && status !== 'stand_by') return null;
  const first = answers[0]?.observacion?.trim();
  if (!first || !answers.every(a => a.observacion?.trim() === first)) {
    return null;
  }
  return first.replace(/^Equipo (inoperativo|en stand by)\b\s*:?\s*/i, '');
}
