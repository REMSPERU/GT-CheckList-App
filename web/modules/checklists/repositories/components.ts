import { getSupabaseClient } from '@/lib/supabase-browser';

export function assetExclusions(assetId: string) {
  return getSupabaseClient()
    .from('equipos')
    .select('checklist_excluded_question_ids')
    .eq('id', assetId)
    .single();
}

export function setAssetQuestion(
  assetId: string,
  questionId: string,
  applies: boolean,
) {
  return getSupabaseClient().rpc('set_checklist_asset_question', {
    asset_id: assetId,
    question_id: questionId,
    applies,
  });
}

export function componentCandidates(
  propertyId: string,
  offset: number,
  pageSize: number,
) {
  return getSupabaseClient()
    .from('equipos')
    .select(
      'id, codigo, estatus, checklist_parent_id, equipamentos!id_equipamento(nombre)',
    )
    .eq('id_property', propertyId)
    .order('codigo')
    .order('id')
    .range(offset, offset + pageSize - 1);
}

export function activeComponents(parentId: string) {
  return getSupabaseClient()
    .from('equipos')
    .select('id, codigo, id_equipamento, equipamentos!id_equipamento(nombre)')
    .eq('checklist_parent_id', parentId)
    .or('estatus.is.null,estatus.not.ilike.INACTIVO')
    .not('id_equipamento', 'is', null)
    .order('codigo')
    .order('id');
}

export function configureSplit(parentId: string) {
  return getSupabaseClient().rpc('configure_split_components', {
    p_parent: parentId,
  });
}

export function attachComponent(parentId: string, code: string) {
  return getSupabaseClient().rpc('attach_checklist_component', {
    p_parent: parentId,
    p_code: code.trim(),
  });
}
