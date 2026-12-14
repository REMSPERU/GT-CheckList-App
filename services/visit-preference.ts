import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import { Alert, Linking } from 'react-native';

export const VISIT_NOTICE =
  'GEMA necesita tu ubicación al abrir el checklist para verificar la visita. Al enviarlo, comparte el resultado, la distancia, la precisión y la hora. Sin permiso queda en borrador.';
type Choice = 'accepted' | 'deferred';
const key = (id: string) => '@gema/checklist-location-consent/v1/' + id;
const choices = new Map<string, Choice>();

export async function readVisitPreference(id: string): Promise<Choice | null> {
  const saved =
    choices.get(id) ?? (await AsyncStorage.getItem(key(id)).catch(() => null));
  return saved === 'accepted' || saved === 'deferred' ? saved : null;
}

export function requiresVisitPermission(
  property?: {
    latitude?: number | null;
    longitude?: number | null;
    checklist_location_radius_m?: number | null;
  } | null,
) {
  if (!property) return false;
  const { latitude, longitude, checklist_location_radius_m: radius } = property;
  return (
    radius != null &&
    radius > 0 &&
    latitude != null &&
    longitude != null &&
    Math.abs(latitude) <= 90 &&
    Math.abs(longitude) <= 180 &&
    (latitude !== 0 || longitude !== 0)
  );
}

export async function readVisitAccess(id: string) {
  const choice = await readVisitPreference(id);
  const permission = await Location.getForegroundPermissionsAsync().catch(
    () => null,
  );
  if (choice === 'accepted' && permission?.granted) return 'granted';
  if (permission && !permission.granted && !permission.canAskAgain)
    return choice ? 'settings' : 'ask-settings';
  return choice ? 'denied' : 'ask';
}

export async function saveVisitPreference(
  id: string,
  allow: boolean,
): Promise<Choice> {
  const value = allow ? 'accepted' : 'deferred';
  choices.set(id, value);
  await AsyncStorage.setItem(key(id), value).catch(() =>
    Alert.alert('No se pudo recordar la elección en este dispositivo.'),
  );
  if (allow) {
    const permission = await Location.getForegroundPermissionsAsync().catch(
      () => null,
    );
    if (permission && !permission.granted) {
      if (permission.canAskAgain) {
        await Location.requestForegroundPermissionsAsync().catch(() => null);
      } else {
        await Linking.openSettings().catch(() =>
          Alert.alert('Abre los ajustes de GEMA para permitir la ubicación.'),
        );
      }
    }
  }
  return value;
}

export async function editVisitPreference(id: string) {
  const access = await readVisitAccess(id);
  Alert.alert('Verificación de la visita', VISIT_NOTICE, [
    { text: 'Cancelar', style: 'cancel' },
    access === 'granted'
      ? {
          text: 'No permitir',
          onPress: () => void saveVisitPreference(id, false),
        }
      : {
          text:
            access === 'settings' || access === 'ask-settings'
              ? 'Abrir ajustes'
              : 'Permitir',
          onPress: () => void saveVisitPreference(id, true),
        },
  ]);
}
