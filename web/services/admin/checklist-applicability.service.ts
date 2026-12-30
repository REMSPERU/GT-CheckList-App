import { vrfKind } from '@/lib/vrf-templates';
import { getSupabaseClient } from '@/lib/supabase-browser';

export interface AssetQuestion {
  id: string;
  text: string;
  weight: number | string | null;
}

export interface AssetExceptions {
  id: string;
  codigo: string | null;
  checklist_excluded_question_ids: string[];
}

/** La plantilla publicada del inmueble sustituye por completo a la general del tipo. */
export async function loadChecklistTemplate(
  propertyId: string,
  typeId: string,
  signal?: AbortSignal,
  detail?: unknown,
) {
  const db = getSupabaseClient();
  const kind = vrfKind(detail);
  if (kind) {
    const specific = db
      .from('current_checklist_vrf_templates')
      .select('questions')
      .eq('property_id', propertyId)
      .eq('equipamento_id', typeId)
      .eq('kind', kind);
    if (signal) specific.abortSignal(signal);
    const { data, error } = await specific.maybeSingle<{
      questions: AssetQuestion[];
    }>();
    if (error) throw error;
    if (data) return { source: 'property' as const, questions: data.questions };
  }
  const lookup = db
    .from('current_checklist_property_templates')
    .select('questions')
    .eq('property_id', propertyId)
    .eq('equipamento_id', typeId);
  if (signal) lookup.abortSignal(signal);
  const template = await lookup.maybeSingle<{ questions: AssetQuestion[] }>();
  if (template.error) throw template.error;
  if (template.data)
    return { source: 'property' as const, questions: template.data.questions };
  const general = db
    .from('preguntas_equipamento')
    .select('id, text:pregunta, weight:ponderado')
    .eq('equipamento_id', typeId)
    .eq('activa', true)
    .order('orden');
  if (signal) general.abortSignal(signal);
  const catalog = await general;
  if (catalog.error) throw catalog.error;
  return {
    source: 'general' as const,
    questions: (catalog.data ?? []) as AssetQuestion[],
  };
}

async function listAssetExceptions(
  propertyId: string,
  typeId: string,
  signal: AbortSignal,
) {
  const db = getSupabaseClient();
  const rows: AssetExceptions[] = [];
  for (let from = 0; ; from += 500) {
    const result = await db
      .from('equipos')
      .select('id,codigo,checklist_excluded_question_ids')
      .eq('id_property', propertyId)
      .eq('id_equipamento', typeId)
      .order('codigo')
      .order('id')
      .range(from, from + 499)
      .abortSignal(signal)
      .returns<AssetExceptions[]>();
    if (result.error) throw result.error;
    rows.push(...result.data);
    if (result.data.length < 500) return rows;
  }
}

/** Las exclusiones se resuelven por ID del activo o del subcomponente que responde. */
export async function loadChecklistApplicability(
  propertyId: string,
  typeId: string,
  signal: AbortSignal,
) {
  const [template, assets] = await Promise.all([
    loadChecklistTemplate(propertyId, typeId, signal),
    listAssetExceptions(propertyId, typeId, signal),
  ]);
  return { ...template, assets };
}
