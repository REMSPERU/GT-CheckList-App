import type { HvacPlan, HvacUnit } from './hvac-services';

export interface Unit {
  id: string;
  code: string | null;
  systemId: string;
  system: string;
  groupId: string;
  group: string;
  family: string | null;
}
export interface Settings {
  version: number;
  hvac: HvacPlan | null;
  assets: Unit[];
  levels: Record<string, number>;
}

// Only the technical demand report uses the GT plant membership.
export function plantMembers(assets: Unit[]): HvacUnit[] {
  return assets.flatMap(a =>
    a.family
      ? [
          {
            id: a.id,
            code: a.code,
            family: a.family,
            weight: null,
            score: null,
            state: 'missing' as const,
          },
        ]
      : [],
  );
}

export function shares(keys: string[], weights: Record<string, number>) {
  const sum = keys.reduce((n, id) => n + (weights[id] ?? 0), 0);
  const missing = keys.filter(id => weights[id] == null).length;
  return Object.fromEntries(
    keys.map(id => [
      id,
      sum > 0
        ? (weights[id] ?? 0) / sum
        : weights[id] == null
          ? 1 / missing
          : 0,
    ]),
  );
}

export function distribution(assets: Unit[], weights: Record<string, number>) {
  const systems = new Map<string, Map<string, Unit[]>>();
  for (const a of assets) {
    const groups = systems.get(a.systemId) ?? new Map<string, Unit[]>();
    const rows = groups.get(a.groupId) ?? [];
    rows.push(a);
    groups.set(a.groupId, rows);
    systems.set(a.systemId, groups);
  }
  const rows = Array.from(systems, ([id, groups]) => {
    const relative = shares([...groups.keys()], weights);
    return {
      id,
      groups: Array.from(groups, ([key, units]) => ({
        key,
        units,
        share: relative[key],
      })),
    };
  });
  const systemShares = shares(
    rows.filter(r => r.groups.some(g => g.share > 0)).map(r => r.id),
    weights,
  );
  return rows.map(r => ({ ...r, share: systemShares[r.id] ?? 0 }));
}

// Reserved for an explicit rollout. The current editor and RPC never receive
// this configuration. Omitted or invalid custom factors cannot reweight a group.
export function assetShares(
  ids: string[],
  config?: {
    assetWeighting: 'equal' | 'custom';
    customFactorsByAssetId: Record<string, number>;
  },
) {
  const custom =
    config?.assetWeighting === 'custom' ? config.customFactorsByAssetId : {};
  if (
    config?.assetWeighting === 'custom' &&
    ids.some(k => !Number.isFinite(custom[k]) || custom[k] <= 0)
  )
    throw new RangeError('Falta un peso positivo por activo.');
  return shares(ids, custom);
}
