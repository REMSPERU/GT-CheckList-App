import { Alert, Linking } from 'react-native';

const PRIVACY_POLICY_URL =
  'https://gema-panel-web.vercel.app/politica-de-privacidad.html';

export async function openPrivacyPolicy() {
  try {
    await Linking.openURL(PRIVACY_POLICY_URL);
  } catch {
    Alert.alert(
      'No se pudo abrir la política de privacidad',
      PRIVACY_POLICY_URL,
    );
  }
}
