import { getSupabaseClient } from '@/lib/supabase-browser';
import type { WeightedQuestion } from '../domain/questions';
import type { VrfKind } from '@/lib/vrf-templates';

export function templateLibrary() {
  return getSupabaseClient()
    .from('checklist_template_library')
    .select('source_key, edition, title, questions')
    .order('edition', { ascending: false })
    .order('source_key');
}

export function currentTemplate(propertyId: string, equipamentoId: string) {
  return getSupabaseClient()
    .from('current_checklist_property_templates')
    .select('version, questions')
    .eq('property_id', propertyId)
    .eq('equipamento_id', equipamentoId);
}

export function lastTemplateVersion(propertyId: string, equipamentoId: string) {
  return getSupabaseClient()
    .from('checklist_property_templates')
    .select('version')
    .eq('property_id', propertyId)
    .eq('equipamento_id', equipamentoId)
    .order('version', { ascending: false })
    .limit(1)
    .maybeSingle();
}

export function publishVrfTemplate(
  propertyId: string,
  vrfKind: VrfKind,
  version: number,
  questions: WeightedQuestion[],
) {
  return getSupabaseClient().rpc('publish_vrf_template', {
    p: propertyId,
    k: vrfKind,
    expected: version,
    items: questions,
  });
}

export function insertTemplate(
  propertyId: string,
  equipamentoId: string,
  version: number,
  questions: WeightedQuestion[],
) {
  return getSupabaseClient().from('checklist_property_templates').insert({
    property_id: propertyId,
    equipamento_id: equipamentoId,
    version,
    questions,
  });
}

export function templatePropertyPage(start: number, signal: AbortSignal) {
  return getSupabaseClient()
    .from('properties')
    .select('id,name')
    .eq('is_active', true)
    .order('name')
    .order('id')
    .range(start, start + 499)
    .abortSignal(signal);
}

export function activeQuestions(target: string) {
  return getSupabaseClient()
    .from('preguntas_equipamento')
    .select('id')
    .eq('equipamento_id', target)
    .eq('activa', true)
    .limit(1);
}

export function archiveConfiguration(
  propertyId: string,
  kind: 'room' | 'template',
  target: string,
  version: number,
) {
  return getSupabaseClient().rpc('archive_checklist_configuration', {
    p_property: propertyId,
    p_kind: kind,
    p_target: target,
    p_version: version,
  });
}

export function templateRevisions(
  vrfKind: VrfKind | undefined,
  propertyId: string,
  typeId: string,
) {
  const query = getSupabaseClient()
    .from(vrfKind ? 'checklist_vrf_templates' : 'checklist_property_templates')
    .select('version,created_at,questions')
    .eq('property_id', propertyId)
    .eq('equipamento_id', typeId);
  if (vrfKind) query.eq('kind', vrfKind);
  return query;
}
