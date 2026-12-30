export interface Correction {
  reason: 'late_sync';
  response: string;
  code: string | null;
  submitted: string;
  received: string;
  previous: number | null;
}
export interface ClosureChange {
  sync_batch_id?: string | null;
  technician_id?: string | null;
  technician?: string | null;
  asset_id?: string | null;
  location?: string | null;
  observed?: number | null;
  revision: number;
  computed: string;
  percent: number | null;
  correction: Correction | null;
}
export interface VrfClosureMember {
  id?: string;
  number?: number;
  prefix?: string;
  outside?: boolean;
  principal?: boolean;
  blocked?: boolean;
  individual?: number;
  state?: 'operativo' | 'inoperativo' | 'stand_by';
  currentCode?: string;
}
export interface HvacUnit {
  vrf?: VrfClosureMember;
  type_name?: string | null;
  system_name?: string;
  group_name?: string;
  id: string;
  code: string | null;
  family: string;
  weight: number | null;
  state: 'running' | 'reserve' | 'down' | 'missing';
  score: number | null;
}
export interface PlantUnit {
  stage: string;
  capacity: number;
}
export interface HvacPlan {
  confirmed: boolean;
  demand: Record<string, number>;
  plant: Record<string, PlantUnit>;
}
export interface ClosureReading {
  asset: string;
  response: string;
  location: string | null;
  submitted: string;
  code: string | null;
  score: number;
}

export interface HvacSnapshot {
  readings?: ClosureReading[];
  day: string;
  pending?: boolean;
  previous?: boolean;
  down_assets?: number;
  at: string;
  revision: number;
  correction?: Correction | null;
  changes?: ClosureChange[];
  version: number;
  hvac: HvacPlan | null;
  units: HvacUnit[];
}

export const unitLabels = {
  running: 'Operativo',
  reserve: 'Stand by',
  down: 'Inoperativo',
  missing: 'Sin verificación',
};
const main = ['Centrífugo', 'Tornillo'];
const auxiliary = 'Data';
const shared = 'Secundario · impulsión';
const services = [...main, auxiliary];
const independent = [
  'Presurización',
  'Extracción de CO',
  'Inyección',
  'Fan Coils',
  'Splits y autocontenido',
  'Jet Fans',
  'Ablandadores',
];
const stagesFor = (name: string) => [
  ...(name === auxiliary ? [] : [name + ' · chiller']),
  name + ' · condensación',
  name + ' · primario',
  name + ' · torre',
];
export const plantStages = [...services.flatMap(stagesFor), shared];
export const isChiller = (stage: string) => stage.endsWith(' · chiller');
export const stagesForFamily = (family: string) =>
  plantStages.filter(stage =>
    family === 'Chillers'
      ? isChiller(stage)
      : family === 'Torres'
        ? stage.endsWith(' · torre')
        : family === 'Bombas HVAC' &&
          !isChiller(stage) &&
          !stage.endsWith(' · torre'),
  );
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const positive = (n: number) => Number.isFinite(n) && n > 0 && n <= 1000000;

export function validPlan(plan: HvacPlan, units: HvacUnit[]) {
  const assigned = new Set<string>();
  let count = 0;
  for (const unit of units) {
    const options = stagesForFamily(unit.family);
    if (!options.length) continue;
    const entry = plan.plant[unit.id];
    if (
      !entry ||
      !options.includes(entry.stage) ||
      !positive(entry.capacity) ||
      (!isChiller(entry.stage) && entry.capacity !== 1)
    )
      return false;
    assigned.add(entry.stage);
    count++;
  }
  if (count !== Object.keys(plan.plant).length) return false;
  return plantStages.every(
    stage =>
      assigned.has(stage) &&
      positive(plan.demand[stage]) &&
      (isChiller(stage) || Number.isInteger(plan.demand[stage])),
  );
}

/** Score service capacity separately from inspection quality. A missing state blocks its entire stage. */
export function hvacReport(plan: HvacPlan, units: HvacUnit[]) {
  const configured = plan.confirmed && validPlan(plan, units);
  const stageOf = (u: HvacUnit) =>
    stagesForFamily(u.family).length ? plan.plant[u.id]?.stage : u.family;
  const extra = Array.from(new Set(units.map(u => u.family))).filter(
    f => !stagesForFamily(f).length && !independent.includes(f),
  );
  const standalone = [...independent, ...extra].filter(name =>
    units.some(unit => unit.family === name),
  );
  const stages = [...plantStages, ...standalone].map(name => {
    const members = units.filter(u => stageOf(u) === name);
    const plant = plantStages.includes(name);
    const demand = plant ? plan.demand[name] : members.length;
    const resolved = members.every(
      u => u.state === 'running' || u.state === 'reserve' || u.state === 'down',
    );
    const available = sum(
      members
        .filter(u => u.state === 'running' || u.state === 'reserve')
        .map(u => (isChiller(name) ? plan.plant[u.id].capacity : 1)),
    );
    const weight = sum(members.map(u => u.weight ?? 0));
    const coverage =
      (!plant || configured) && resolved && members.length && demand > 0
        ? Math.min(1, available / demand)
        : null;
    const failed = members.some(u => u.state === 'down');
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
    return { name, demand, available, coverage, weight, backup, members };
  });
  const resolve = (name: string) => stages.find(s => s.name === name)!;
  const common = resolve(shared);
  const required = sum(main.map(name => resolve(name + ' · chiller').demand));
  const rows = [...services, ...standalone].map(name => {
    const links = services.includes(name)
      ? stagesFor(name).map(resolve)
      : [resolve(name)];
    let weight: number | null = sum(links.map(s => s.weight));
    if (main.includes(name)) {
      // Shared secondary pumps limit each circuit. Their weight is counted only once.
      links.push(common);
      weight = configured
        ? weight +
          (common.weight * resolve(name + ' · chiller').demand) / required
        : null;
    }
    const coverage = links.every(s => s.coverage !== null)
      ? Math.min(...links.map(s => s.coverage!))
      : null;
    const contribution =
      weight !== null && coverage !== null ? weight * coverage : null;
    return { name, weight, coverage, contribution, links };
  });
  const totalWeight = sum(rows.map(r => r.weight ?? 0));
  const score =
    configured &&
    rows.every(r => r.contribution !== null) &&
    Math.abs(totalWeight - 100) < 0.0001
      ? sum(rows.map(r => r.contribution!))
      : null;
  const critical = units.filter(
    u =>
      u.state === 'down' &&
      ['Presurización', 'Extracción de CO'].includes(u.family),
  );
  return { score, rows, stages, critical, configured };
}
