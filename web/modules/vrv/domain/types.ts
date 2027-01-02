import type { UbicacionOption } from '@/lib/ubicacion';
export type Asset = {
  ordinal?: number | null;
  duplicate?: boolean;
  id: string;
  code: string;
  place: string;
  model: string;
  voltage?: string;
  gas?: string;
  brand: string;
  out: boolean;
  sys: string;
  suggestion?: string;
  zone?: string;
  changes?: Record<string, unknown>;
  summary?: string[];
  technical?: Record<string, unknown>;
};
export type System = { id: string; name: string };
export type Data = {
  prefix: string;
  levels: UbicacionOption[];
  site: string;
  serials: { COND: number; EVA: number };
  version: string;
  others: Row[];
  units: Asset[];
  systems: System[];
  log: string[];
  next: number;
};

export type Row = Asset & { kind: string; detail: string | null };
export type State = Omit<Data, 'units' | 'levels'> & {
  units: Row[];
  floor: number | null;
  basement: number | null;
};
export type Successor = {
  id: string;
  place?: string;
  model?: string;
  brand?: string;
};
