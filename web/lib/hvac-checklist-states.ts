import type { Unit, State } from './hvac-simulation';

export interface Reading {
  code: string;
  root: string;
  state: string | null;
  submitted_at: string | null;
}

/** Never fill gaps with simulated availability or use the old parent checklist. */
export function applyChecklists(units: Unit[], readings: Reading[]): Unit[] {
  const groups = new Map<string, Reading[]>();
  for (const reading of readings) {
    const code = reading.code.trim().toUpperCase();
    const group = groups.get(code) ?? [];
    group.push(reading);
    groups.set(code, group);
  }
  return units.map(unit => {
    if (!unit.factor) return unit;
    const matches = groups.get(unit.code) ?? [];
    let state: State = 'Pendiente';
    let note = '';
    if (!matches.length) note = 'Sin activo vigente';
    else if (new Set(matches.map(r => r.root)).size > 1)
      note = 'Código duplicado';
    else if (matches.some(r => r.state === 'inoperativo'))
      state = 'Inoperativo';
    else if (
      matches.some(
        r =>
          !r.submitted_at || !['operativo', 'stand_by'].includes(r.state ?? ''),
      )
    )
      note = 'Falta checklist';
    else if (matches.some(r => r.state === 'stand_by'))
      note = 'Verificar reserva';
    else state = 'En marcha';
    if (!note) {
      const dates = matches.flatMap(r =>
        r.submitted_at
          ? [
              new Date(r.submitted_at).toLocaleDateString('es-PE', {
                timeZone: 'America/Lima',
              }),
            ]
          : [],
      );
      note = [...new Set(dates)].join(' · ');
    }
    return { ...unit, state, note };
  });
}
