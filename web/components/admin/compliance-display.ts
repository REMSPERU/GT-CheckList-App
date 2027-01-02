export const REPORT_BATCH = 20;
export const colors = {
  on_time: 'bg-emerald-50 text-emerald-900',
  late: 'bg-orange-50 text-orange-900',
  pending: 'bg-slate-100 text-slate-700',
  overdue: 'bg-rose-50 text-rose-800',
};
export const frequencies: Record<string, string> = {
  DIARIA: 'Diaria',
  INTERDIARIA: 'Interdiaria',
  SEMANAL: 'Semanal',
  QUINCENAL: 'Quincenal',
  MENSUAL: 'Mensual',
};
export const card =
  'min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm';
export const control =
  'min-h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40';
export const table =
  'w-full border-collapse text-left text-sm text-slate-700 [&_th]:bg-slate-50 [&_th]:text-xs [&_th]:font-bold [&_td]:px-4 [&_td]:py-3 [&_th]:px-4 [&_th]:py-3 [&_tr]:border-b [&_tr]:border-slate-100';

export function dateLabel(value: string) {
  return value.slice(8, 10) + '/' + value.slice(5, 7) + '/' + value.slice(0, 4);
}

export type Change = (updates: Record<string, string>) => void;
