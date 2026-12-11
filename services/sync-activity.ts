let active = 0;
const listeners = new Set<() => void>();

export const getSyncBusy = () => active > 0;

export function subscribeSyncBusy(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Keep navigation blocked until the last overlapping refresh releases its lock. */
export function beginSyncActivity() {
  active += 1;
  if (active === 1) listeners.forEach(listener => listener());
  let released = false;
  return () => {
    if (released) return;
    released = true;
    active -= 1;
    if (active === 0) listeners.forEach(listener => listener());
  };
}
