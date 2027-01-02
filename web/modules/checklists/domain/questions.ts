import { componentQuestion } from '@/lib/checklist-components';
export interface QuestionDraft {
  id: string;
  text: string;
  percent: string;
}

export function makeQuestionDraft(text = '', percent = ''): QuestionDraft {
  return { id: crypto.randomUUID(), text, percent };
}

export function percentageUnits(percent: string): number {
  const value = percent.trim();
  if (!/^\d{1,3}(?:[.,]\d{1,2})?$/.test(value)) return 0;

  const units = Math.round(Number(value.replace(',', '.')) * 100);
  return units <= 10_000 ? units : 0;
}

export interface WeightedQuestion {
  id: string;
  text: string;
  weight: number;
}
export function questionDrafts(rows: WeightedQuestion[]) {
  return rows.map(q => ({
    id: q.id,
    text: q.text,
    percent: String(Number((q.weight * 100).toFixed(2))),
  }));
}
export function weightedQuestions(rows: QuestionDraft[]) {
  return rows.map(q => ({
    id: q.id,
    text: q.text.trim(),
    weight: percentageUnits(q.percent) / 10000,
  }));
}
export function questionStats(rows: QuestionDraft[]) {
  const weights = rows.map(q => percentageUnits(q.percent));
  const totalUnits = weights.reduce((a, b) => a + b, 0);
  const valid =
    rows.length > 0 &&
    rows.length <= 200 &&
    totalUnits === 10000 &&
    weights.every(Boolean) &&
    rows.every(
      q =>
        componentQuestion(q.text).text.trim() && q.text.trim().length <= 1000,
    );
  return { totalUnits, valid, weights };
}
