import { useSyncExternalStore } from 'react';
let revision = 0;
let confirmedAt = 0;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const current = () => revision;
const lastConfirmed = () => confirmedAt;
export function confirmMirrorChecked() {
  confirmedAt = Date.now();
  listeners.forEach(listener => listener());
}
export function useLastMirrorCheck() {
  return useSyncExternalStore(subscribe, lastConfirmed, lastConfirmed);
}
export function notifyMirrorUpdated() {
  revision++;
  listeners.forEach(listener => listener());
}
export function useMirrorRevision() {
  return useSyncExternalStore(subscribe, current, current);
}
