import type { ChecklistLocationEvidence } from '../types/checklist-verification';

export function unconfirmedChecklistLocation(
  reason: NonNullable<ChecklistLocationEvidence['reason']>,
): ChecklistLocationEvidence {
  return {
    status: 'unconfirmed',
    reason,
    capturedAt: null,
    accuracyM: null,
    distanceM: null,
  };
}

export function evaluateChecklistLocation(
  property: { latitude: number; longitude: number; radiusM: number },
  reading: {
    latitude: number;
    longitude: number;
    accuracy: number | null;
    timestamp: number;
    mocked?: boolean;
  },
): ChecklistLocationEvidence {
  const { latitude, longitude, accuracy, timestamp, mocked } = reading;
  if (mocked) return unconfirmedChecklistLocation('simulated');
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    Math.abs(latitude) > 90 ||
    Math.abs(longitude) > 180 ||
    !Number.isFinite(new Date(timestamp).getTime())
  ) {
    return unconfirmedChecklistLocation('unavailable');
  }

  const rad = Math.PI / 180;
  const a =
    Math.sin(((latitude - property.latitude) * rad) / 2) ** 2 +
    Math.cos(property.latitude * rad) *
      Math.cos(latitude * rad) *
      Math.sin(((longitude - property.longitude) * rad) / 2) ** 2;
  const distance = 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(a)));
  const accuracyM =
    accuracy !== null && Number.isFinite(accuracy) && accuracy > 0
      ? accuracy
      : null;
  const capturedAt = new Date(timestamp).toISOString();

  let status: ChecklistLocationEvidence['status'] = 'unconfirmed';
  if (accuracyM !== null) {
    if (distance + accuracyM <= property.radiusM) status = 'within';
    else if (distance - accuracyM > property.radiusM) status = 'outside';
  }
  return {
    status,
    capturedAt,
    accuracyM: accuracyM === null ? null : Math.round(accuracyM),
    distanceM: Math.round(distance),
    reason: status === 'unconfirmed' ? 'low_accuracy' : null,
  };
}
