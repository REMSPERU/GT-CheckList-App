import { useEffect, useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
let revision = 0;
const checks = new Map<string, number>();
const savedAt = new Map<string, number>();
const storageKey = (user: string) => '@sync:last-check:' + user;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const current = () => revision;
export function confirmMirrorChecked(user: string, dataChanged = false) {
  const now = Date.now();
  checks.set(user, now);
  listeners.forEach(listener => listener());
  if (!dataChanged && now - (savedAt.get(user) ?? 0) < 30_000) return;
  savedAt.set(user, now);
  void AsyncStorage.setItem(storageKey(user), String(now)).catch(() => {
    if (savedAt.get(user) === now) savedAt.delete(user);
  });
}
export function useLastMirrorCheck(user?: string) {
  useEffect(() => {
    if (!user || checks.has(user)) return;
    void AsyncStorage.getItem(storageKey(user)).then(value => {
      const saved = Number(value);
      if (saved > 0 && !checks.has(user)) {
        checks.set(user, saved);
        listeners.forEach(listener => listener());
      }
    }).catch(() => {});
  }, [user]);
  const snapshot = () => (user && checks.get(user)) || 0;
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}
export function notifyMirrorUpdated() {
  revision++;
  listeners.forEach(listener => listener());
}
export function useMirrorRevision() {
  return useSyncExternalStore(subscribe, current, current);
}
