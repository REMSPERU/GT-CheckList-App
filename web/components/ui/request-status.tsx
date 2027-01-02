'use client';
import { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';
import s from './request-status.module.css';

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
      aria-atomic="true"
      className={s.status + ' ' + className}>
      {offline ? (
        <WifiOff size={16} aria-hidden />
      ) : (
        <span className={s.ring} aria-hidden />
      )}
      <span>
        {offline ? 'Sin conexión. Revisa tu red.' : children}
        {slow && !offline && (
          <small className={s.slow}>Está tardando más de lo habitual.</small>
        )}
      </span>
    </span>
  );
}

export function LoadingPanel({
  children,
  variant = 'rows',
}: {
  children: React.ReactNode;
  variant?: 'rows' | 'chart' | 'cards';
}) {
  return (
    <div className={s.panel} data-variant={variant}>
      <RequestStatus>{children}</RequestStatus>
      <div className={s.placeholder} aria-hidden="true">
        {Array.from({ length: variant === 'chart' ? 9 : 3 }, (_, i) => (
          <span key={i} />
        ))}
      </div>
    </div>
  );
}
