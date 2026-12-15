import type {
  AdminChecklistAnswerItem,
  AdminChecklistResponseRow,
} from '@/types/admin';

export interface ChecklistWeightedScore {
  earned: number;
  lost: number;
  total: number;
  percent: number | null;
}

export function getAnswerWeight(answer: AdminChecklistAnswerItem): number {
  const weight = parseWeight(answer.ponderado);
  return answer.weight_unit === 'fraction' ? weight * 100 : weight;
}

/** Round only the displayed shares, allocating spare hundredths by largest remainder. */
export function applicableWeightPercentages(
  items: { id: string; weight: number | string | null }[],
): Map<string, number> {
  const weights = items.map(({ id, weight }) => ({
    id,
    value: Math.max(0, parseWeight(weight)),
  }));
  const total = weights.reduce((sum, item) => sum + item.value, 0);
  if (!total) return new Map();

  const shares = weights.map(({ id, value }) => {
    const exact = (value / total) * 10000;
    const units = Math.floor(exact);
    return { id, units, remainder: exact - units };
  });
  const extra = 10000 - shares.reduce((sum, item) => sum + item.units, 0);
  shares.sort((a, b) => b.remainder - a.remainder || a.id.localeCompare(b.id));
  return new Map(
    shares.map(({ id, units }, i) => [id, (units + (i < extra ? 1 : 0)) / 100]),
  );
}

export function getChecklistWeightedScore(
  response: AdminChecklistResponseRow,
): ChecklistWeightedScore {
  const estado = response.estado_operatividad;

  if (estado === 'stand_by') {
    return {
      total: 0,
      earned: 0,
      lost: 0,
      percent: null,
    };
  }

  if (estado === 'inoperativo') {
    return {
      total: 0,
      earned: 0,
      lost: 0,
      percent: 0,
    };
  }

  const total = response.answers.reduce(
    (sum, answer) => sum + getAnswerWeight(answer),
    0,
  );
  const earned = response.answers.reduce(
    (sum, answer) => sum + (answer.status_ok ? getAnswerWeight(answer) : 0),
    0,
  );

  return {
    total,
    earned,
    lost: total - earned,
    percent: total > 0 ? (earned / total) * 100 : null,
  };
}

export function formatWeight(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

function parseWeight(value: number | string | null | undefined): number {
  if (value === null || value === undefined || value === '') return 0;

  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}
