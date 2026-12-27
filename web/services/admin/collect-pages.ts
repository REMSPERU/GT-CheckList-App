/** La consulta debe tener un orden estable que termine en una clave única. */
export async function collectPages<T>(
  load: (
    from: number,
    to: number,
  ) => PromiseLike<{ data: T[] | null; error: unknown }>,
): Promise<T[]> {
  const result: T[] = [];
  const size = 500;
  for (let offset = 0; ; offset += size) {
    const { data, error } = await load(offset, offset + size - 1);
    if (error) throw error;
    if (!data) return result;
    result.push(...data);
    if (data.length < size) return result;
  }
}
