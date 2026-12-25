const number = new Intl.NumberFormat('es-PE', { maximumFractionDigits: 2 });
export function percent(value: number | null | undefined) {
  return value == null ? '—' : number.format(value) + ' %';
}

export function impactPercent(loss: number | null) {
  if (loss == null) return '—';
  if (loss === 0) return percent(0);
  return loss < 0.01 ? '< 0.01 %' : '−' + percent(loss);
}
