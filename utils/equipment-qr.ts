function isValidEquipmentCode(value: string) {
  return /^[A-Z0-9][A-Z0-9_-]{2,}$/i.test(value);
}

export function extractEquipmentCode(rawValue: string) {
  const value = rawValue.trim();

  if (!value) {
    return '';
  }

  if (isValidEquipmentCode(value)) {
    return value;
  }

  try {
    const parsed = JSON.parse(value) as Record<string, unknown>;
    const jsonCode =
      parsed.equipoCodigo ?? parsed.codigo ?? parsed.code ?? parsed.equipo;

    if (typeof jsonCode === 'string' && isValidEquipmentCode(jsonCode.trim())) {
      return jsonCode.trim();
    }
  } catch {
    // QR legacy puede venir como texto plano o URL, no siempre como JSON.
  }

  try {
    const url = new URL(value);
    const queryCode =
      url.searchParams.get('equipoCodigo') ??
      url.searchParams.get('codigo') ??
      url.searchParams.get('code') ??
      url.searchParams.get('equipo');

    if (queryCode?.trim() && isValidEquipmentCode(queryCode.trim())) {
      return queryCode.trim();
    }

    const pathSegments = url.pathname.split('/').filter(Boolean);
    const pathCode = pathSegments[pathSegments.length - 1]?.trim();

    if (pathCode && isValidEquipmentCode(pathCode)) {
      return pathCode;
    }
  } catch {
    return '';
  }

  return '';
}
