'use client';

import { useEffect, useState, useId } from 'react';
import { getSupabaseClient } from '@/lib/supabase-browser';
import { limaDay, shiftDay } from '@/lib/checklist-period';

export function useLimaDay() {
  const [day, setDay] = useState(limaDay);
  useEffect(() => {
    let timer: number;
    function sync() {
      window.clearTimeout(timer);
      const now = limaDay();
      setDay(now);
      const midnight = Date.parse(shiftDay(now, 1) + 'T00:00:00-05:00');
      timer = window.setTimeout(
        sync,
        Math.max(100, midnight - Date.now() + 100),
      );
    }
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', sync);
    };
  }, []);
  return day;
}

type Request<T> = (signal: AbortSignal) => Promise<T>;
interface ReportState<T> {
  request: Request<T>;
  report?: T;
  time?: string;
  error?: boolean;
}

/** Only opaque invalidations are public to authenticated users. Fetch actual rows under RLS. */
export function useChecklistReport<T>(
  request: Request<T>,
  live: boolean | 'global',
) {
  const id = useId();
  const [state, setState] = useState<ReportState<T>>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let running = false;
    let queued = false;
    let timer: number;
    let connected = false;
    async function load() {
      if (signal.aborted || document.hidden) return;
      if (running) {
        queued = true;
        return;
      }
      running = true;
      try {
        const report = await request(signal);
        if (!signal.aborted)
          setState({
            request,
            report,
            time: new Date().toLocaleTimeString('es-PE', {
              timeZone: 'America/Lima',
              hour: '2-digit',
              minute: '2-digit',
            }),
          });
      } catch {
        if (!signal.aborted)
          setState(prev =>
            prev?.request === request
              ? { ...prev, error: true }
              : { request, error: true },
          );
      } finally {
        running = false;
        if (queued && !signal.aborted) {
          queued = false;
          invalidate();
        }
      }
    }
    function invalidate() {
      window.clearTimeout(timer);
      timer = window.setTimeout(load, 350);
    }
    const db = getSupabaseClient();
    const channel =
      live === true
        ? db
            .channel('web-checklists-' + id)
            .on(
              'postgres_changes',
              {
                event: 'UPDATE',
                schema: 'public',
                table: 'gema_sync_revisions',
              },
              ({ new: revision }) => {
                if (
                  ['checklist', 'inventory', 'catalog'].includes(
                    revision.domain,
                  )
                )
                  invalidate();
              },
            )
            .subscribe(status => {
              const reconnect = status === 'SUBSCRIBED';
              if (reconnect && !connected) invalidate();
              connected = reconnect;
            })
        : null;
    // A deadline can pass even if nobody submitted a checklist.
    const poll = live
      ? window.setInterval(load, live === 'global' ? 60000 : 30000)
      : undefined;
    document.addEventListener('visibilitychange', load);
    window.addEventListener('online', load);
    void load();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      window.clearInterval(poll);
      document.removeEventListener('visibilitychange', load);
      window.removeEventListener('online', load);
      if (channel) void db.removeChannel(channel);
    };
  }, [id, live, request, attempt]);
  return {
    state: state?.request === request ? state : null,
    previousReport: state?.request !== request ? state?.report : undefined,
    refresh: () => retry(n => n + 1),
  };
}
