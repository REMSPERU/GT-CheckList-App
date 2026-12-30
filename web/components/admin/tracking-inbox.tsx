'use client';
import {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  useRef,
} from 'react';
import Link from 'next/link';
import { Bell, ChevronDown, ChevronRight } from 'lucide-react';
import { getSupabaseClient } from '@/lib/supabase-browser';
import s from './checklist-tracking.module.css';

type Notice = {
  id: string;
  property_id: string;
  technician: string;
  work_day: string;
  building: string;
  person: string;
  justified: boolean;
};
type Inbox = { count: number; items: Notice[] };
const Context = createContext<{
  data: Inbox | null;
  error: boolean;
  load: (read?: string) => Promise<boolean>;
} | null>(null);

export function TrackingProvider({
  enabled,
  children,
}: {
  enabled: boolean;
  children: React.ReactNode;
}) {
  const [data, setData] = useState<Inbox | null>(null);
  const [error, fail] = useState(false);
  const request = useRef(0);
  const marking = useRef(false);
  const load = useCallback(async (read?: string) => {
    if (!read && marking.current) return false;
    if (read) marking.current = true;
    const id = ++request.current;
    const result = await getSupabaseClient().rpc('tracking_inbox', {
      p_read: read ?? null,
    });
    if (read) marking.current = false;
    if (id === request.current) {
      fail(!!result.error);
      setData(result.error ? null : result.data);
    }
    return !result.error;
  }, []);
  useEffect(() => {
    if (!enabled) return;
    const refresh = () => {
      if (!document.hidden) void load();
    };
    refresh();
    const timer = setInterval(refresh, 60000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [enabled, load]);
  return (
    <Context.Provider value={enabled ? { data, error, load } : null}>
      {children}
    </Context.Provider>
  );
}
// Solo confirmar la lectura cuando el caso autorizado se haya mostrado.
export function useTrackingRead(notice: string, ready: boolean) {
  const inbox = useContext(Context);
  const load = inbox?.load;
  const [key, id] = notice.split('.');
  const entry = inbox?.data?.items.find(item => item.id === id);
  const matches =
    entry && entry.technician + entry.property_id + entry.work_day === key;
  useEffect(() => {
    if (ready && matches && load && document.getElementById('tracking-detail'))
      void load(id);
  }, [ready, matches, load, id]);
}
export function TrackingLink({ onNavigate }: { onNavigate: () => void }) {
  const inbox = useContext(Context);
  if (!inbox?.data?.count) return null;
  return (
    <Link
      href="/admin/checklist/seguimiento?avisos=1"
      onClick={onNavigate}
      className="gn-find gn-notices"
      aria-label={'Avisos de seguimiento, ' + inbox.data.count + ' sin leer'}>
      <Bell size={16} />
      <span>Avisos</span>
      <b aria-live="polite">{inbox.data.count}</b>
    </Link>
  );
}
export function TrackingInbox({
  open,
  onOpen,
}: {
  open: boolean;
  onOpen: (item: Notice) => void;
}) {
  const inbox = useContext(Context);

  if (!inbox) return null;
  if (inbox.error)
    return (
      <button className={s.retry} onClick={() => void inbox.load()}>
        No se pudieron consultar los avisos. Reintentar
      </button>
    );
  if (!inbox.data?.count)
    return open && inbox.data ? (
      <p role="status">Estás al día con los avisos.</p>
    ) : null;
  return (
    <details className={s.inbox} key={String(open)} open={open}>
      <summary>
        <Bell size={16} />
        Avisos sin leer <b>{inbox.data.count}</b>
        <ChevronDown size={16} />
      </summary>
      <div>
        {inbox.data.items.map(item => (
          <button key={item.id} onClick={() => onOpen(item)}>
            <span>
              <b>{item.person}</b>
              <small>{item.building}</small>
            </span>
            <span data-received={item.justified}>
              {item.justified ? 'Justificación recibida' : 'Por justificar'}
            </span>
            <time dateTime={item.work_day}>
              {new Date(item.work_day + 'T12:00:00').toLocaleDateString(
                'es-PE',
                { day: 'numeric', month: 'short', year: 'numeric' },
              )}
            </time>
            <ChevronRight size={16} />
          </button>
        ))}
      </div>
    </details>
  );
}
