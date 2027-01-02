import type { WeightedQuestion } from './questions';
export interface Room {
  custom_questions: WeightedQuestion[] | null;
  id: string;
  name: string;
  active: boolean;
  version: number;
  system_id: string;
  source_key: string | null;
  edition: string | null;
  asset_ids: string[];
  frequency: string;
}
export interface Template {
  source_key: string;
  edition: string;
  system_id: string;
  system_name: string;
  title: string;
  questions: WeightedQuestion[];
}
export interface Equipment {
  id: string;
  codigo: string;
  ubicacion: string | null;
  id_equipamento: string;
}
export interface Catalog {
  rooms: Room[];
  templates: Template[];
  assets: Equipment[];
  groups: Map<string, string>;
}
export function keyOf(
  item: Pick<Room, 'source_key' | 'system_id' | 'edition'>,
) {
  return [item.system_id, item.source_key, item.edition].join('/');
}

export function assetCount(room: Room) {
  return (
    room.asset_ids.length +
    (room.asset_ids.length === 1 ? ' activo' : ' activos')
  );
}
