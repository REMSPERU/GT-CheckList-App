export const states = [
  'En marcha',
  'Stand by',
  'Inoperativo',
  'Pendiente',
] as const;
export type State = (typeof states)[number];

export interface Unit {
  code: string;
  family: string;
  stage: string;
  factor: number;
  state: State;
  note: string;
}

export interface Stage {
  name: string;
  unit: 'TR' | 'equipos';
  // null means one independent requirement per included unit.
  demand: number | null;
}
export interface Scenario {
  weights: { name: string; percent: number }[];
  stages: Stage[];
  units: Unit[];
}

export const circuits = ['Centrífugo', 'Tornillo', 'Data'];
export const shared = 'Secundario · impulsión';
export const isCritical = (family: string) =>
  family === 'Presurización' || family === 'Extracción de CO';
const serviceOf = (stage: string) => stage.split(' · ')[0];

export function calculateHvac({ weights, stages, units }: Scenario) {
  const active = units.filter(u => u.factor > 0);
  const sum = (list: Unit[]) => list.reduce((s, u) => s + u.factor, 0);
  const base = weights.reduce((s, f) => s + f.percent, 0);
  const valid =
    weights.every(
      f => Number.isFinite(f.percent) && f.percent >= 0 && f.percent <= 100,
    ) && Math.abs(base - 100) < 0.0001;
  const included = weights
    .filter(f => active.some(u => u.family === f.name))
    .reduce((s, f) => s + f.percent, 0);
  const usable = valid && included > 0;
  const families = weights.map(f => {
    const members = active.filter(u => u.family === f.name);
    const factor = sum(members);
    return {
      ...f,
      count: members.length,
      factor,
      share: usable ? (factor ? f.percent / included : 0) : null,
    };
  });
  const byName = new Map(families.map(f => [f.name, f]));
  const allocations = new Map(
    active.map(u => {
      const family = byName.get(u.family);
      if (!family) throw new Error('Familia sin peso base.');
      return [
        u.code,
        family.share === null
          ? null
          : (family.share * u.factor) / family.factor,
      ];
    }),
  );
  const details = stages.map(stage => {
    const members = active.filter(u => u.stage === stage.name);
    const demand = stage.demand ?? members.length;
    const available = sum(
      members.filter(u => u.state === 'En marcha' || u.state === 'Stand by'),
    );
    const failed = members.some(u => u.state === 'Inoperativo');
    const pending =
      members.some(u => u.state === 'Pendiente') ||
      !members.length ||
      !Number.isFinite(demand) ||
      demand <= 0 ||
      (stage.unit === 'equipos' && !Number.isInteger(demand));
    const coverage = pending ? null : Math.min(1, available / demand);
    const backup =
      coverage === null
        ? 'Pendiente'
        : coverage < 1
          ? 'Servicio afectado'
          : available > demand
            ? 'Reserva disponible'
            : failed
              ? 'Respaldo perdido'
              : 'Demanda cubierta';
    const weight = members.reduce(
      (w, u) => w + (allocations.get(u.code) ?? 0),
      0,
    );
    return { ...stage, demand, available, coverage, backup, weight };
  });
  const plant = circuits.slice(0, 2);
  const cooling = details.filter(d => d.unit === 'TR');
  const totalDemand = cooling.reduce((n, d) => n + d.demand, 0);
  const common = details.find(d => d.name === shared);
  const services = [
    ...circuits,
    ...stages.filter(s => s.demand === null).map(s => s.name),
  ].map(name => {
    const own = details.filter(d => serviceOf(d.name) === name);
    let weight: number | null = usable
      ? own.reduce((n, d) => n + d.weight, 0)
      : null;
    if (plant.includes(name)) {
      // Shared pumps contribute only once to the weight, but constrain both circuits.
      const tr = own.find(d => d.unit === 'TR');
      if (common) own.push(common);
      weight =
        weight !== null &&
        common &&
        tr &&
        cooling.every(d => Number.isFinite(d.demand) && d.demand > 0)
          ? weight + (common.weight * tr.demand) / totalDemand
          : null;
    }
    const coverage =
      own.length && own.every(d => d.coverage !== null)
        ? Math.min(...own.map(d => d.coverage!))
        : null;
    const contribution =
      coverage !== null && weight !== null ? coverage * weight : null;
    const limitedBy =
      coverage !== null && coverage < 1
        ? own.filter(d => d.coverage === coverage).map(d => d.name)
        : [];
    return { name, coverage, weight, contribution, limitedBy };
  });
  const totalWeight = services.reduce((n, s) => n + (s.weight ?? 0), 0);
  const score =
    services.every(s => s.contribution !== null) &&
    Math.abs(totalWeight - 1) < 1e-8
      ? services.reduce((n, s) => n + s.contribution!, 0)
      : null;
  const critical = active.filter(
    u => isCritical(u.family) && u.state === 'Inoperativo',
  );
  return {
    score,
    services,
    details,
    families,
    allocations,
    critical,
    base,
    usable,
    count: active.length,
    pending: active.filter(u => u.state === 'Pendiente').length,
  };
}
