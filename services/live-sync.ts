import { AppState } from 'react-native';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';

export type SyncDomain = 'catalog' | 'inventory' | 'maintenance' | 'checklist';
export type SyncRevisions = Record<SyncDomain, string>;

export async function readSyncRevisions(): Promise<SyncRevisions | null> {
  const { data, error } = await supabase
    .from('gema_sync_revisions')
    .select('domain,revision');
  if (error || !data) return null;
  const versions = Object.fromEntries(
    data.map(row => [row.domain, row.revision]),
  );
  return ['catalog', 'inventory', 'maintenance', 'checklist'].every(
    key => typeof versions[key] === 'string',
  )
    ? (versions as SyncRevisions)
    : null;
}

/** Reconnects and missed socket messages use the same authoritative revision check. */
export function startLiveSync(
  refresh: () => Promise<void>,
  resetAccount: () => void,
) {
  let channel: RealtimeChannel | null = null;
  let user: string | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running = false;
  let pending = false;
  let stopped = false;
  const active = () =>
    !stopped &&
    user &&
    AppState.currentState !== 'background' &&
    AppState.currentState !== 'inactive';
  const schedule = () => {
    if (!active()) return;
    pending = true;
    if (running || timer) return;
    timer = setTimeout(async () => {
      timer = undefined;
      if (!active()) return;
      pending = false;
      running = true;
      try {
        await refresh();
      } catch (error) {
        console.warn('[SYNC] Actualización automática pendiente:', error);
      } finally {
        running = false;
        if (pending) schedule();
      }
    }, 350);
  };
  const disconnect = () => {
    const previous = channel;
    channel = null;
    if (previous) void supabase.removeChannel(previous);
  };
  const connect = () => {
    if (!active()) {
      disconnect();
      return;
    }
    if (!channel) {
      const next = supabase.channel('gema-sync-' + user);
      channel = next;
      next
        // Postgres replication can become ready after the websocket joins.
        .on('system', {}, notice => {
          if (channel === next && notice?.status === 'ok') schedule();
        })
        .on(
          'postgres_changes',
          { event: 'UPDATE', schema: 'public', table: 'gema_sync_revisions' },
          schedule,
        )
        .subscribe(status => {
          if (channel !== next) return;
          if (status === 'CLOSED') disconnect();
          schedule();
        });
    }
    schedule();
  };
  const auth = supabase.auth.onAuthStateChange((_event, session) => {
    const next = session?.user.id ?? null;
    if (next !== user) {
      disconnect();
      resetAccount();
      user = next;
      setTimeout(connect, 0);
    }
  });
  const state = AppState.addEventListener('change', connect);
  // Only revision markers are requested when nothing changed. A closed channel
  // is recreated here, even if the user stays on the same screen.
  const fallback = setInterval(connect, 10_000);
  return () => {
    stopped = true;
    clearInterval(fallback);
    clearTimeout(timer);
    state.remove();
    auth.data.subscription.unsubscribe();
    disconnect();
  };
}
