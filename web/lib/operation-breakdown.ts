import type { HvacUnit } from './hvac-services';

export type OperationSummary = ReturnType<typeof operationBreakdown>;

export function hasOperationalObservations(unit: HvacUnit) {
  return unit.state === 'running' && unit.score != null && unit.score < 100;
}

function assessedWeight(unit: HvacUnit) {
  return unit.score == null ? 0 : Math.max(0, unit.weight ?? 0);
}

/** Descompone el cierre usando el peso sin redondear de los activos evaluados. */
export function operationBreakdown(units: HvacUnit[]) {
  const covered = units.reduce((sum, u) => sum + assessedWeight(u), 0);
  const subcategories = new Map<string, HvacUnit[]>();
  for (const unit of units) {
    const key = JSON.stringify([
      unit.system_name,
      unit.group_name ?? unit.family,
    ]);
    const group = subcategories.get(key) ?? [];
    group.push(unit);
    subcategories.set(key, group);
  }

  const groups = Array.from(subcategories, ([key, members]) => {
    const items = members.map(unit => {
      const weight = assessedWeight(unit);
      const loss =
        weight && covered && unit.score != null
          ? ((100 - unit.score) * weight) / covered
          : null;
      return { unit, weight, loss };
    });
    items.sort(
      (a, b) =>
        (b.loss ?? -1) - (a.loss ?? -1) ||
        (a.unit.code ?? '').localeCompare(b.unit.code ?? '', 'es', {
          numeric: true,
        }),
    );
    const totalWeight = members.reduce(
      (sum, u) => sum + Math.max(0, u.weight ?? 0),
      0,
    );
    const weight = items.reduce((sum, i) => sum + i.weight, 0);
    const weightedSum = items.reduce(
      (sum, i) => sum + i.weight * (i.unit.score ?? 0),
      0,
    );
    return {
      key,
      name: members[0].group_name || members[0].family || 'Sin subcategoría',
      system: members[0].system_name,
      total: members.filter(u => (u.weight ?? 0) > 0).length,
      assessed: items.filter(i => i.weight > 0).length,
      down: items.filter(i => i.weight > 0 && i.unit.state === 'down').length,
      score: weight ? weightedSum / weight : null,
      loss: weight ? items.reduce((sum, i) => sum + (i.loss ?? 0), 0) : null,
      weight,
      totalWeight,
      unitWeight: members.every(u => u.weight === members[0].weight)
        ? members[0].weight
        : null,
      items,
    };
  });
  groups.sort(
    (a, b) =>
      (b.loss ?? -1) - (a.loss ?? -1) || a.name.localeCompare(b.name, 'es'),
  );
  const byCategory = new Map<string, typeof groups>();
  for (const group of groups) {
    const name = group.system?.trim() || 'Sin categoría';
    const subcategories = byCategory.get(name) ?? [];
    subcategories.push(group);
    byCategory.set(name, subcategories);
  }
  const categories = Array.from(byCategory, ([name, subcategories]) => {
    const summary = subcategories.reduce(
      (sum, group) => ({
        assessed: sum.assessed + group.assessed,
        total: sum.total + group.total,
        weight: sum.weight + group.weight,
        weightedScore: sum.weightedScore + (group.score ?? 0) * group.weight,
        loss: sum.loss + (group.loss ?? 0),
        down: sum.down + group.down,
      }),
      { assessed: 0, total: 0, weight: 0, weightedScore: 0, loss: 0, down: 0 },
    );
    return {
      name,
      subcategories,
      assessed: summary.assessed,
      total: summary.total,
      down: summary.down,
      score: summary.weight ? summary.weightedScore / summary.weight : null,
      loss: summary.weight ? summary.loss : null,
    };
  }).sort(
    (a, b) =>
      (b.loss ?? -1) - (a.loss ?? -1) || a.name.localeCompare(b.name, 'es'),
  );

  return {
    groups,
    categories,
    affected: units.filter(
      u => assessedWeight(u) > 0 && u.score !== null && u.score < 100,
    ).length,
    loss: covered ? groups.reduce((sum, g) => sum + (g.loss ?? 0), 0) : null,
  };
}
