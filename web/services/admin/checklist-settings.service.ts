import { vrfKinds, type VrfKind } from '@/lib/vrf-templates';
import { getSupabaseClient } from '@/lib/supabase-browser';
import type {
  AssetQuestion,
  AssetExceptions,
} from './checklist-applicability.service';

interface Published {
  equipamento_id: string;
  questions: AssetQuestion[];
  version: number;
}
interface CatalogQuestion extends AssetQuestion {
  equipamento_id: string;
}

/** Carga por inmueble. Las preguntas de catálogo se consultan solo donde no hay plantilla propia. */
export async function loadPropertySettings(
  propertyId: string,
  typeIds: string[],
  signal: AbortSignal,
  vrfType?: string,
) {
  const db = getSupabaseClient();
  const published = new Map<string, Published>();
  const excluded = new Map<string, string[]>();
  async function loadTemplates() {
    for (let from = 0; ; from += 500) {
      const { data, error } = await db
        .from('current_checklist_property_templates')
        .select('equipamento_id,questions,version')
        .eq('property_id', propertyId)
        .order('equipamento_id')
        .range(from, from + 499)
        .abortSignal(signal)
        .returns<Published[]>();
      if (error) throw error;
      for (const item of data) published.set(item.equipamento_id, item);
      if (data.length < 500) break;
    }
    const missing = typeIds.filter(k => !published.has(k));
    for (let i = 0; i < missing.length; i += 60) {
      for (let from = 0; ; from += 500) {
        const { data, error } = await db
          .from('preguntas_equipamento')
          .select('equipamento_id,id,text:pregunta,weight:ponderado')
          .eq('activa', true)
          .in('equipamento_id', missing.slice(i, i + 60))
          .order('equipamento_id')
          .order('orden')
          .order('id')
          .range(from, from + 499)
          .abortSignal(signal)
          .returns<CatalogQuestion[]>();
        if (error) throw error;
        for (const question of data) {
          const k = question.equipamento_id;
          const item: Published = published.get(k) ?? {
            equipamento_id: k,
            questions: [],
            version: 0,
          };
          item.questions.push(question);
          published.set(k, item);
        }
        if (data.length < 500) break;
      }
    }
  }
  async function loadExclusions() {
    for (let from = 0; ; from += 500) {
      const { data, error } = await db
        .from('equipos')
        .select('id,checklist_excluded_question_ids')
        .eq('id_property', propertyId)
        .neq('checklist_excluded_question_ids', '{}')
        .order('id')
        .range(from, from + 499)
        .abortSignal(signal)
        .returns<
          Pick<AssetExceptions, 'id' | 'checklist_excluded_question_ids'>[]
        >();
      if (error) throw error;
      data.forEach(item =>
        excluded.set(item.id, item.checklist_excluded_question_ids),
      );
      if (data.length < 500) break;
    }
  }
  const kinds = new Map<string, VrfKind>();
  async function loadVrf() {
    if (!vrfType || !typeIds.includes(vrfType)) return;
    const versions = await db
      .from('current_checklist_vrf_templates')
      .select('equipamento_id,kind,version,questions')
      .eq('property_id', propertyId)
      .eq('equipamento_id', vrfType)
      .abortSignal(signal)
      .returns<(Published & { kind: VrfKind })[]>();
    if (versions.error) throw versions.error;
    for (const row of versions.data)
      published.set(vrfType + '/' + row.kind, row);
    for (let from = 0; ; from += 500) {
      const result = await db
        .from('equipos')
        .select('id,kind:equipment_detail->>tipo')
        .eq('id_property', propertyId)
        .eq('id_equipamento', vrfType)
        .order('id')
        .range(from, from + 499)
        .abortSignal(signal)
        .returns<{ id: string; kind: VrfKind }[]>();
      if (result.error) throw result.error;
      for (const row of result.data)
        if (vrfKinds.includes(row.kind)) kinds.set(row.id, row.kind);
      if (result.data.length < 500) break;
    }
  }
  await Promise.all([loadTemplates(), loadExclusions(), loadVrf()]);
  return { published, excluded, kinds };
}
