import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

export function BackLink({
  href,
  label,
  compact = false,
  scroll,
}: {
  href: string;
  label: string;
  compact?: boolean;
  scroll?: boolean;
}) {
  return (
    <Link
      href={href}
      scroll={scroll}
      title={'Volver a ' + label}
      aria-label={'Volver a ' + label}
      className={
        'inline-flex shrink-0 items-center justify-center gap-2 rounded-lg border border-[#d6e3e4] bg-white text-[13px] font-semibold text-[#244252] transition-colors hover:border-[#a7ccc3] hover:bg-[#eef8f5] hover:text-[#00634d] focus-visible:outline-2 focus-visible:outline-emerald-700 ' +
        (compact ? 'size-9' : 'h-9 px-3')
      }>
      <ArrowLeft size={16} aria-hidden />
      {!compact && label}
    </Link>
  );
}
