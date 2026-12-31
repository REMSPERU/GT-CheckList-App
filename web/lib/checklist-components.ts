import { isRetiredAsset } from './asset-status';
import type {
  AdminEquipmentTypeRow,
  AdminChecklistAnswerItem,
} from '@/types/admin';

// IDs seeded by configure_checklist_components. Only the general catalog lacks an inventory.
export const SPLIT_TYPES = [
  '74db8729-b342-40ed-8a53-e22fb90466b3',
  '2720c775-d709-4376-a390-11664db338e1',
];

export interface ChecklistAsset {
  id: string;
  id_equipamento: string | null;
  codigo: string | null;
  estatus: string | null;
  checklist_parent_id: string | null;
}

export function categoryName(name: string) {
  return /^splits?$/i.test(name.trim()) ? 'Split' : name;
}

export function splitParent(types: AdminEquipmentTypeRow[]) {
  return types.find(
    type =>
      categoryName(type.nombre) === 'Split' && !SPLIT_TYPES.includes(type.id),
  );
}

export function componentLabel(name: string) {
  return name.replace(/^split\s*[·/]\s*/i, '');
}

export interface ChecklistTarget {
  id: string;
  label: string;
  // A parent code can differ entirely from the code on the component.
  assets: Map<string, string | null>;
}

/** A checklist belongs to a child if the asset has active components, just as in the app. */
export function propertyChecklistGroups(
  assets: ChecklistAsset[],
  types: AdminEquipmentTypeRow[],
) {
  const names = new Map(types.map(type => [type.id, type]));
  const active = assets.filter(a => !isRetiredAsset(a.estatus));
  const byId = new Map(active.map(asset => [asset.id, asset]));
  const parents = new Set(
    active
      .filter(asset => asset.id_equipamento)
      .map(asset => asset.checklist_parent_id),
  );
  const groups = new Map<string, Map<string, ChecklistTarget>>();
  for (const asset of active) {
    if (!asset.id_equipamento || parents.has(asset.id)) continue;
    const parent = asset.checklist_parent_id
      ? byId.get(asset.checklist_parent_id)
      : null;
    if (asset.checklist_parent_id && !parent) continue;
    const owner = parent?.id_equipamento ?? asset.id_equipamento;
    const type = names.get(asset.id_equipamento);
    if (!type) continue;
    const targets = groups.get(owner) ?? new Map<string, ChecklistTarget>();
    const target = targets.get(type.id) ?? {
      id: type.id,
      label: parent ? componentLabel(type.nombre) : 'Sin subcomponentes',
      assets: new Map<string, string | null>(),
    };
    target.assets.set(asset.id, parent?.codigo ?? null);
    targets.set(type.id, target);
    groups.set(owner, targets);
  }
  return types
    .filter(type => groups.has(type.id))
    .map(type => ({
      value: type.id,
      label: [type.systemId ? type.systemName : '', categoryName(type.nombre)]
        .filter(Boolean)
        .join(' · '),
      targets: [...groups.get(type.id)!.values()].sort(
        (a, b) =>
          Number(a.id === type.id) - Number(b.id === type.id) ||
          a.label.localeCompare(b.label, 'es'),
      ),
    }));
}

// Older combined templates store the component in the question. Keep that prefix
// when editing these templates, without treating it as a real asset relationship.
export function componentQuestion(value: string) {
  const match = value?.match(
    /^(\s*\(\s*(evaporador|condensador)\s*\)\s*[-:–.]?\s*)/i,
  );
  if (!match) return { title: '', prefix: '', text: value };
  return {
    title:
      match[2].toLowerCase() === 'evaporador' ? 'Evaporador' : 'Condensador',
    prefix: match[1],
    text: value.slice(match[1].length),
  };
}

export function questionLabel(value: string) {
  const { title, text } = componentQuestion(value);
  return title ? title + ' · ' + text : text;
}

/** Preserve the original answer IDs, photos and weights when displaying past visits. */
export function answerSections(answers: AdminChecklistAnswerItem[]) {
  const sections = new Map<string, AdminChecklistAnswerItem[]>();
  for (const answer of answers) {
    const { title, text } = componentQuestion(answer.pregunta);
    const rows = sections.get(title) ?? [];
    rows.push(title ? { ...answer, pregunta: text } : answer);
    sections.set(title, rows);
  }
  return [...sections].map(([title, rows]) => ({
    title: title || (sections.size > 1 ? 'General' : ''),
    rows,
  }));
}
