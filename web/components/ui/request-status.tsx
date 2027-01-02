'use client';
import { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';
import s from './request-status.module.css';

export function LoadingSpinner() {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 20 20"
      className={s.ring}
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5">
      <circle cx="10" cy="10" r="8" opacity=".22" />
      <path d="M10 2a8 8 0 0 1 8 8" strokeLinecap="round" />
    </svg>
  );
}

export function RequestStatus({
  children,
  className = '',
  centered = false,
}: {
  children: React.ReactNode;
  className?: string;
  centered?: boolean;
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
      className={[s.status, centered && s.centered, className]
        .filter(Boolean)
        .join(' ')}>
      {offline ? <WifiOff size={16} aria-hidden /> : <LoadingSpinner />}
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
