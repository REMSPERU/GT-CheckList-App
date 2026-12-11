import * as Location from 'expo-location';

import type { ChecklistLocationEvidence } from '@/types/checklist-verification';
import {
  evaluateChecklistLocation,
  unconfirmedChecklistLocation,
} from '@/utils/checklist-visit';

const LOCATION_TIMEOUT_MS = 8_000;
const MAX_FIX_AGE_MS = 15_000;

export async function captureChecklistLocation(
  property: {
    latitude: number | null;
    longitude: number | null;
    radiusM: number;
  },
  signal: AbortSignal,
): Promise<ChecklistLocationEvidence> {
  const openedAt = Date.now();
  const { latitude, longitude } = property;
  if (
    latitude === null ||
    longitude === null ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    Math.abs(latitude) > 90 ||
    Math.abs(longitude) > 180 ||
    (latitude === 0 && longitude === 0)
  ) {
    return unconfirmedChecklistLocation('missing_coordinates');
  }

  try {
    let permission = await Location.getForegroundPermissionsAsync();
    if (signal.aborted) return unconfirmedChecklistLocation('unavailable');
    if (!permission.granted && permission.canAskAgain) {
      permission = await Location.requestForegroundPermissionsAsync();
    }
    if (signal.aborted) return unconfirmedChecklistLocation('unavailable');
    if (!permission.granted) return unconfirmedChecklistLocation('permission');

    return await new Promise(resolve => {
      let subscription: Location.LocationSubscription | undefined;
      let finished = false;
      let bestEvidence: ChecklistLocationEvidence | null = null;
      const finish = (result: ChecklistLocationEvidence) => {
        if (finished) return;
        finished = true;
        clearTimeout(timeout);
        subscription?.remove();
        signal.removeEventListener('abort', cancel);
        resolve(result);
      };
      const cancel = () => finish(unconfirmedChecklistLocation('unavailable'));
      const timeout = setTimeout(
        () => finish(bestEvidence ?? unconfirmedChecklistLocation('timeout')),
        LOCATION_TIMEOUT_MS,
      );
      signal.addEventListener('abort', cancel, { once: true });

      void Location.watchPositionAsync(
        {
          accuracy: Location.Accuracy.High,
          // The technician can remain beside the equipment while GPS refines its fix.
          distanceInterval: 0,
          mayShowUserSettingsDialog: false,
        },
        reading => {
          if (
            finished ||
            reading.timestamp < openedAt ||
            Math.abs(Date.now() - reading.timestamp) > MAX_FIX_AGE_MS
          )
            return;
          const evidence = evaluateChecklistLocation(
            { latitude, longitude, radiusM: property.radiusM },
            {
              ...reading.coords,
              timestamp: reading.timestamp,
              mocked: reading.mocked,
            },
          );
          if (
            evidence.status !== 'unconfirmed' ||
            evidence.reason === 'simulated'
          ) {
            finish(evidence);
          } else if (
            !bestEvidence ||
            (evidence.accuracyM ?? Infinity) <
              (bestEvidence.accuracyM ?? Infinity)
          ) {
            bestEvidence = evidence;
          }
        },
        cancel,
      )
        .then(watcher => {
          if (finished) watcher.remove();
          else subscription = watcher;
        })
        .catch(cancel);
    });
  } catch {
    return unconfirmedChecklistLocation('unavailable');
  }
}
