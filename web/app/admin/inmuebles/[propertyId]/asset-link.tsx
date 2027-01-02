'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import type { ReactNode } from 'react';

export function AssetLink({
  id,
  children,
  context,
  className,
}: {
  id: string;
  children: ReactNode;
  context?: Record<string, string>;
  className?: string;
}) {
  const path = usePathname();
  const params = new URLSearchParams(useSearchParams().toString());
  for (const [k, v] of Object.entries(context ?? {})) {
    if (v) params.set(k, v);
    else params.delete(k);
  }
  const origin = path + '?' + params;
  params.set('ficha', id);
  const href = path + '?' + params;
  return (
    <Link
      className={className}
      href={href}
      onNavigate={event => {
        event.preventDefault();
        window.history.replaceState(null, '', origin);
        window.history.pushState({ fromList: true }, '', href);
        window.scrollTo({ top: 0, behavior: 'instant' });
      }}>
      {children}
    </Link>
  );
}
