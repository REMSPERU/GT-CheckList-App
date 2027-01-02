import type { Asset } from './types';

export function movementItems(
  inventory: Asset[],
  ids: Set<string>,
  replacements: Record<string, Asset>,
) {
  return inventory
    .filter(a => ids.has(a.id))
    .map(a => {
      const r = replacements[a.id];
      return {
        id: a.id,
        version: a.version,
        previous: a.events?.[0]?.group,
        replacement: r
          ? { id: r.id, code: r.code, floor: r.floor, detail: r.detail }
          : null,
      };
    });
}
