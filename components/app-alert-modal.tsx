import React from 'react';
import {
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  Pressable,
  View,
} from 'react-native';

interface AppAlertModalProps {
  visible: boolean;
  title: string;
  message: string;
  buttonText?: string;
  onClose: () => void;
  confirmAction?: {
    label: string;
    onPress: () => void;
    disabled?: boolean;
  };
}

export function AppAlertModal({
  visible,
  title,
  message,
  buttonText = 'Aceptar',
  onClose,
  confirmAction,
}: AppAlertModalProps) {
  return (
    <Modal
      animationType="fade"
      transparent
      visible={visible}
      onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.card}>
          <Text style={styles.title}>{title}</Text>
          <ScrollView style={styles.messageScroll}>
            <Text style={styles.message}>{message}</Text>
          </ScrollView>

          <View style={confirmAction && styles.actions}>
            <Pressable
              style={({ pressed }) => [
                styles.button,
                confirmAction && styles.secondaryButton,
                pressed && styles.pressed,
              ]}
              disabled={confirmAction?.disabled}
              onPress={onClose}
              accessibilityRole="button">
              <Text
                style={[
                  styles.buttonText,
                  confirmAction && styles.secondaryButtonText,
                ]}>
                {buttonText}
              </Text>
            </Pressable>
            {confirmAction && (
              <Pressable
                style={({ pressed }) => [
                  styles.button,
                  styles.confirmButton,
                  (pressed || confirmAction.disabled) && styles.pressed,
                ]}
                disabled={confirmAction.disabled}
                onPress={confirmAction.onPress}
                accessibilityRole="button">
                <Text style={styles.buttonText}>{confirmAction.label}</Text>
              </Pressable>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 20,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '90%',
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 18,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    color: '#0F172A',
  },
  messageScroll: {
    flexGrow: 0,
  },
  message: {
    marginTop: 8,
    fontSize: 14,
    lineHeight: 20,
    color: '#334155',
  },
  button: {
    marginTop: 16,
    minHeight: 42,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: '#0891B2',
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
  },
  secondaryButton: {
    flex: 1,
    backgroundColor: '#F1F5F9',
  },
  secondaryButtonText: {
    color: '#334155',
  },
  confirmButton: {
    flex: 1.4,
  },
  pressed: {
    opacity: 0.86,
  },
});
