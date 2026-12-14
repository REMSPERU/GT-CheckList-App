import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import { Alert, Linking } from 'react-native';

export const VISIT_NOTICE =
  'Al abrir el checklist, GEMA usa tu ubicación para verificar la visita y guarda la distancia, la precisión y la hora. Puedes continuar sin ubicación.';
type Choice = 'accepted' | 'deferred';
const key = (id: string) => '@gema/checklist-location-consent/v1/' + id;
const choices = new Map<string, Choice>();

export async function readVisitPreference(id: string): Promise<Choice | null> {
  const saved =
    choices.get(id) ?? (await AsyncStorage.getItem(key(id)).catch(() => null));
  return saved === 'accepted' || saved === 'deferred' ? saved : null;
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
    if (permission && !permission.granted && permission.canAskAgain)
      await Location.requestForegroundPermissionsAsync().catch(() => null);
  }
  return value;
}

export async function editVisitPreference(id: string) {
  const current = await readVisitPreference(id);
  const enabled =
    current === 'accepted' &&
    (await Location.getForegroundPermissionsAsync().catch(() => null))?.granted;
  Alert.alert('Verificación de la visita', VISIT_NOTICE, [
    { text: 'Cancelar', style: 'cancel' },
    { text: 'No permitir', onPress: () => void saveVisitPreference(id, false) },
    ...(enabled
      ? []
      : [
          {
            text: 'Permitir',
            onPress: async () => {
              await saveVisitPreference(id, true);
              const permission =
                await Location.getForegroundPermissionsAsync().catch(
                  () => null,
                );
              if (permission && !permission.granted && !permission.canAskAgain)
                await Linking.openSettings().catch(() => null);
            },
          },
        ]),
  ]);
}
