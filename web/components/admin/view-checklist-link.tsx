import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import s from './response-evidence-preview.module.css';

export function ViewChecklistLink({ href }: { href: string }) {
  return (
    <Link
      data-checklist-link=""
      className={s.viewChecklist}
      prefetch={false}
      href={href}>
      Ver checklist <ArrowUpRight size={16} aria-hidden />
    </Link>
  );
}
