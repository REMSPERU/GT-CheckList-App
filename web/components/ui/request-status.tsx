'use client';
import { useEffect, useState } from 'react';
import { LoaderCircle, WifiOff } from 'lucide-react';

export function RequestStatus({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const [slow, setSlow] = useState(false);
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    const connection = () => setOffline(!navigator.onLine);
    connection();
    const timer = window.setTimeout(() => setSlow(true), 4000);
    window.addEventListener('online', connection);
    window.addEventListener('offline', connection);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('online', connection);
      window.removeEventListener('offline', connection);
    };
  }, []);
  return (
    <span
      role="status"
      className={
        'inline-flex flex-wrap items-center gap-2 text-sm ' + className
      }>
      {offline ? (
        <WifiOff size={15} aria-hidden />
      ) : (
        <LoaderCircle
          size={15}
          className="motion-safe:animate-spin"
          aria-hidden
        />
      )}
      {offline ? 'Sin conexión. Revisa tu red.' : children}
      {slow && !offline && <small>Está tardando más de lo habitual.</small>}
    </span>
  );
}
