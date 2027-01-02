export type EventRow = {
  issue?: string;
  action: string;
  date: string;
  reason?: string;
  actor?: string;
  timestamp?: string;
  note?: string;
  evidence?: string;
  group?: string;
  cancelMaintenance?: boolean;
  replacement?: { from: string; id: string; code: string };
};

export type Asset = {
  brand: string | null;
  model: string | null;
  id: string;
  site: string;
  siteId: string;
  version: string | null;
  type: string;
  code: string;
  floor: string | null;
  detail: string | null;
  loc: string;
  cat: string;
  parent: string | null;
  parentId: string | null;
  pending: number;
  extra: number;
  state: string;
  events: EventRow[] | null;
  changes?: (EventRow & { fields?: string[] })[] | null;
};

// Nombres y categorías se transmiten una vez por catálogo.
export interface InventorySummary {
  groups: {
    sites: Record<string, string> | null;
    types: Record<string, [string, string]> | null;
    counts: [string, string | null, number][];
  };
  records: Asset[];
}

export type Group = Pick<Asset, 'siteId' | 'site' | 'cat' | 'type'> & {
  kind: string | null;
  count: number;
};
export type Scope = {
  groups: Group[];
  q: string;
  missing: string[];
  lookup?: string;
  limited?: boolean;
};
