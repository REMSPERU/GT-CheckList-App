import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { IndicatorComparison } from './indicator-comparison';

export const metadata: Metadata = {
  title: 'Medidores de operatividad | GEMA',
  robots: { index: false, follow: false },
};

export default function OperabilityPreview() {
  if (process.env.NODE_ENV !== 'development') notFound();
  return (
    <main className="mx-auto grid max-w-[68rem] gap-5 px-4 pb-8 pt-7 sm:px-8">
      <h1 className="m-0 text-4xl font-semibold leading-none tracking-[-0.035em] text-[#072e27]">
        Medidores de operatividad
      </h1>
      <IndicatorComparison />
    </main>
  );
}
