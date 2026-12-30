export function systemReference(prefix: string, id: string) {
  return id
    ? [prefix, 'AA', 'VRV', id.padStart(2, '0')].filter(Boolean).join('-')
    : '';
}

export function unitLabel(unit: {
  code: string;
  out?: boolean;
  principal?: boolean;
  ordinal?: number | null;
}) {
  const name = unit.principal
    ? 'Condensador principal'
    : unit.out
      ? 'Condensador'
      : unit.out === false
        ? 'Evaporador'
        : '';
  // La numeración de vinculación solo sirve para distinguir códigos antiguos.
  if (/-VRV-(COND|EVA)-[0-9]+$/.test(unit.code)) return name;
  return unit.ordinal
    ? name + ' ' + String(unit.ordinal).padStart(2, '0')
    : name;
}

export function unitSeries(outside: boolean) {
  return outside ? 'VRV-COND' : 'VRV-EVA';
}

export function unitCode(prefix: string, outside: boolean, serial: number) {
  return [prefix, unitSeries(outside), String(serial).padStart(3, '0')].join(
    '-',
  );
}
