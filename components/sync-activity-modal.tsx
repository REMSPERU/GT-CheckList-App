import { useSyncExternalStore } from 'react';
import { ActivityIndicator, Modal, StyleSheet, Text, View } from 'react-native';
import { getSyncBusy, subscribeSyncBusy } from '@/services/sync-activity';

export function SyncActivityModal() {
  const busy = useSyncExternalStore(
    subscribeSyncBusy,
    getSyncBusy,
    getSyncBusy,
  );
  if (!busy) return null;
  return (
    <Modal
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={() => {}}>
      <View style={styles.overlay} accessibilityViewIsModal>
        <View
          style={styles.card}
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel="Sincronizando"
          accessibilityLiveRegion="polite">
          <ActivityIndicator size="small" color="#0e7490" />
          <Text style={styles.label}>Sincronizando…</Text>
        </View>
      </View>
    </Modal>
  );
}
const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(15,23,42,0.35)',
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 20,
  },
  label: { color: '#0f172a', fontSize: 16, fontWeight: '600' },
});
