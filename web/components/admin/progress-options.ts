export const progressStates = [
  { value: 'PLANIFICACION', label: 'Planificación' },
  { value: 'EN_CURSO', label: 'En curso' },
  { value: 'PAUSADO', label: 'Pausado' },
  { value: 'RETRASADO', label: 'Retrasado' },
  { value: 'COMPLETADO', label: 'Completado' },
];

export function viewerOptions(
  viewers: readonly { id: string; display_name: string }[],
  empty: string,
) {
  return [
    { value: '', label: empty },
    ...viewers.map(v => ({ value: v.id, label: v.display_name })),
  ];
}
