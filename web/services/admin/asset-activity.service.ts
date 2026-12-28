import { getSupabaseClient } from '@/lib/supabase-browser';

export const JOURNAL_PAGE_SIZE = 12;

interface Movement {
  key: string;
  asset: string;
  code: string;
  site: string;
  type: string;
  stamp: string;
  kind: string;
  actor: string | null;
  detail: string | null;
  fields: string[] | null;
  extra?: {
    before?: Record<string, unknown>;
    after?: Record<string, unknown>;
    effective?: string;
    replacement?: string;
    notes?: string;
    file?: string;
    batch?: string;
  };
}
export interface JournalPage {
  rows: Movement[];
  total: number;
  asOf: string;
}

export interface AssetLink {
  action: string;
  date: string;
  replacement?: string | null;
  code?: string | null;
}

interface AssetActivity {
  link: AssetLink | null;
  journal: JournalPage | null;
}

/** Solo para lecturas de pantalla. Nunca comparte datos entre sesiones. */
export async function readAssetActivity(
  ref: string | null,
  filters: Record<string, string | number> | null,
  signal?: AbortSignal,
): Promise<AssetActivity> {
  const request = getSupabaseClient().rpc('gema_web_asset_activity', {
    ref,
    filters,
  });
  if (signal) request.abortSignal(signal);
  const { data, error } = await request;
  if (error || !data || (filters && !data.journal))
    throw error ?? new Error('No se pudieron consultar los movimientos.');
  return data;
}
