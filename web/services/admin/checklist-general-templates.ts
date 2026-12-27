import { getSupabaseClient } from '@/lib/supabase-browser';
export interface GeneralQuestion {
  id: string;
  typeId: string;
  text: string;
  weight: number;
  active: boolean;
}
export interface GeneralChange {
  type_id: string;
  sites: string[];
  previous: GeneralQuestion[];
  questions: { id: string; text: string; weight: number }[];
}
export async function readGeneralQuestions(signal: AbortSignal) {
  const { data, error } = await getSupabaseClient()
    .rpc('checklist_general_templates')
    .abortSignal(signal);
  if (error || !Array.isArray(data))
    throw new Error('No se pudieron cargar las preguntas.');
  return data as GeneralQuestion[];
}
export async function applyGeneralChanges(changes: GeneralChange[]) {
  const { data, error } = await getSupabaseClient().rpc(
    'apply_general_templates',
    { p_changes: changes },
  );
  if (error?.code === 'P0015') throw new Error(error.message);
  if (error?.code === '40001')
    throw new Error(
      'Cambió la plantilla o su alcance. Vuelve a Configuración y revisa los inmuebles.',
    );
  if (error || data !== changes.length)
    throw new Error(
      'No se guardaron las plantillas generales. Vuelve a intentarlo.',
    );
}
