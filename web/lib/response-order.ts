export function parseOrder(value: string | null) {
  return value === 'asc' ||
    value === 'desc' ||
    value === 'oldest' ||
    value === 'az' ||
    value === 'za'
    ? value
    : '';
}
