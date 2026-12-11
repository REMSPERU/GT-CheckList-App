import { useSyncExternalStore } from 'react';
let revision = 0;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const current = () => revision;
export function notifyMirrorUpdated() {
  revision++;
  listeners.forEach(listener => listener());
}
export function useMirrorRevision() {
  return useSyncExternalStore(subscribe, current, current);
}
