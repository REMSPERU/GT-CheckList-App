import {
  getChecklistCountsByEquipo,
  validateLocalChecklistSchedule,
} from './checklist';
import { checklistCategory, getChecklistTargets } from './checklist-catalog';

export interface AssetProgress {
  completed: number;
  required: number;
  conflicts: number;
}

/** Resolve the period once per checklist type, then roll up by physical asset. */
export async function getChecklistAssetProgress(
  propertyId: string,
  rootType?: string,
) {
  const targets = await getChecklistTargets(propertyId, rootType);
  const assets = new Map<string, AssetProgress>();
  const byType = new Map<string, typeof targets>();
  const now = new Date().toISOString();
  for (const target of targets) {
    // In the equipment list, standalone assets already have their own period.
    if (rootType && target.id === target.rootId) continue;
    const asset = assets.get(target.rootId) ?? {
      completed: 0,
      required: 0,
      conflicts: 0,
    };
    assets.set(target.rootId, asset);
    if (!target.scheduledFrequency) continue;
    const rows = byType.get(target.typeId) ?? [];
    rows.push(target);
    byType.set(target.typeId, rows);
  }

  await Promise.all(
    Array.from(byType, async ([typeId, rows]) => {
      const period = await validateLocalChecklistSchedule(
        propertyId,
        typeId,
        null,
        now,
        { calendarPreview: true },
      );
      if (
        !period.period_start ||
        !period.frequency ||
        !period.occurrences_per_day
      )
        return;
      const counts = await getChecklistCountsByEquipo(
        propertyId,
        typeId,
        period.frequency,
        period.period_start,
      );
      const byId = new Map(counts.map(count => [count.equipo_id, count]));
      for (const row of rows) {
        const asset = assets.get(row.rootId)!;
        asset.required++;
        const count = byId.get(row.id);
        if (!count) continue;
        asset.conflicts += count.conflict_count;
        if (
          count.synced_count + count.pending_count >=
          period.occurrences_per_day
        )
          asset.completed++;
      }
    }),
  );

  const categories = new Map<
    string,
    { id: string; name: string; total: number; completed: number }
  >();
  const seen = new Set<string>();
  for (const row of targets) {
    const asset = assets.get(row.rootId);
    if (!asset?.required || seen.has(row.rootId)) continue;
    seen.add(row.rootId);
    const category = categories.get(row.rootType) ?? {
      id: row.rootType,
      name: checklistCategory(row.rootName),
      total: 0,
      completed: 0,
    };
    category.total++;
    if (asset.completed === asset.required && !asset.conflicts)
      category.completed++;
    categories.set(row.rootType, category);
  }
  return { assets, categories: Array.from(categories.values()), targets };
}
