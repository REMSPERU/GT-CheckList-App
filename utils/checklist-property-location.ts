interface PropertyLocation {
  id: string;
  latitude?: number | null;
  longitude?: number | null;
  checklist_location_radius_m?: number | null;
}

/** Older servers omit the radius column. A configured null explicitly disables GPS. */
export function getSyncedChecklistLocation(
  property: PropertyLocation,
): [number | null, number | null, number | null] {
  const pilot = property.id === '6b9a771f-1280-4f05-9d1f-91edf33fddd5';
  if (pilot && !('checklist_location_radius_m' in property)) {
    const hasPoint = property.latitude != null && property.longitude != null;
    return hasPoint
      ? [property.latitude!, property.longitude!, 100]
      : [-12.12508, -77.023494, 100];
  }
  return [
    property.latitude ?? null,
    property.longitude ?? null,
    property.checklist_location_radius_m ?? null,
  ];
}
