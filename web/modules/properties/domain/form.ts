interface PropertyInput {
  name: string;
  code: string;
  address: string;
  city: string;
  floor: string;
  basement: string;
  imageUrl: string | null;
  isActive?: boolean;
}

function level(value: string) {
  if (!value.trim()) return null;
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 0)
    throw new Error('Revisa la cantidad de pisos y sótanos.');
  return number;
}

export function propertyPayload(input: PropertyInput) {
  const name = input.name.trim();
  const code = input.code.trim();
  const city = input.city.trim();
  const address = input.address.trim();
  if (!name || !code || !city || !address)
    throw new Error('Completa los campos obligatorios.');
  return {
    name,
    code,
    city,
    address,
    floor: level(input.floor),
    basement: level(input.basement),
    image_url: input.imageUrl || null,
    ...(input.isActive === undefined ? {} : { is_active: input.isActive }),
  };
}

export function propertyError(error: unknown) {
  if (
    typeof error === 'object' &&
    error &&
    'code' in error &&
    error.code === '23505'
  )
    return 'Ya existe un inmueble con ese código. Usa otro código.';
  return error instanceof Error
    ? error.message
    : 'No se pudo guardar el inmueble. Revisa los datos y vuelve a intentar.';
}
