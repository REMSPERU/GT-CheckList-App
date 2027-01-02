import { getSupabaseClient } from '@/lib/supabase-browser';
import type { EventRow } from '../domain/types';
import type { movementItems } from '../domain/movement';

export async function saveMovement(
  event: EventRow,
  items: ReturnType<typeof movementItems>,
  receipt?: File,
) {
  const attachment = receipt
    ? await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(',')[1]);
        reader.onerror = () => reject(new Error('No se pudo leer el archivo.'));
        reader.readAsDataURL(receipt);
      })
    : undefined;
  // El RPC valida el rol en la misma transacción y acepta la evidencia de 5 MB.
  const { error } = await getSupabaseClient().rpc('gema_move_assets', {
    cmd: { ...event, items, filename: receipt?.name, file: attachment },
  });
  if (error)
    throw Error(
      error.code === '23505'
        ? 'Código o reemplazo repetido. Verifica la selección.'
        : ['P0001', '42501'].includes(error.code)
          ? error.message
          : 'No se pudo completar el movimiento. Revisa los datos.',
    );
}
