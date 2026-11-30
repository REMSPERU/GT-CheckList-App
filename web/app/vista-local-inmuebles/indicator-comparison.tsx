'use client';

import { useState } from 'react';
import { Snowflake } from 'lucide-react';

import { OperabilityDemoCard } from './operability-demo-card';

const EXAMPLES = [100, 75, 50, 25, 0];
const BAR_STYLES = [
  { value: 'bar', label: 'Línea al borde' },
  { value: 'segments', label: 'Segmentos' },
] as const;

export function IndicatorComparison() {
  const [percentage, setPercentage] = useState(75);
  const [barStyle, setBarStyle] = useState<'bar' | 'segments'>('bar');

  return (
    <>
      <fieldset className="m-0 min-w-0 border-0 border-b border-[#d9e3de] p-0 pb-4">
        <legend className="flex items-center gap-2 p-0 text-base font-semibold text-[#0b2d25]">
          <Snowflake size={18} aria-hidden="true" />
          Climatización (HVAC)
        </legend>
        <p className="mt-1 mb-2 text-sm leading-relaxed text-slate-600">
          Simulación. Por ahora la operatividad del inmueble equivale a la de
          climatización.
        </p>
        <div className="flex max-w-2xl items-center gap-4">
          <input
            aria-label="Porcentaje de climatización"
            aria-valuetext={`${percentage}%`}
            id="hvac-percentage"
            type="range"
            min={0}
            max={100}
            step={1}
            value={percentage}
            onChange={event => setPercentage(event.currentTarget.valueAsNumber)}
            className="h-9 min-w-0 flex-1 cursor-pointer accent-[#17654c] focus-visible:rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
          />
          <output
            htmlFor="hvac-percentage"
            className="w-[4.5ch] text-right text-lg font-semibold tabular-nums text-[#072e27]">
            {percentage}%
          </output>
        </div>
        <div className="mt-1 flex flex-wrap gap-2">
          {EXAMPLES.map(value => (
            <button
              type="button"
              key={value}
              aria-pressed={value === percentage}
              onClick={() => setPercentage(value)}
              className="min-h-9 min-w-14 rounded-lg border border-[#cbdad1] bg-white px-2 text-sm font-semibold tabular-nums text-[#345548] hover:border-[#628576] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 aria-pressed:border-[#072e27] aria-pressed:bg-[#072e27] aria-pressed:text-white">
              {value}%
            </button>
          ))}
        </div>
      </fieldset>
      <div className="grid gap-6 md:grid-cols-2">
        <section className="grid min-w-0 grid-rows-[auto_1fr] gap-2.5">
          <div className="flex min-h-9 flex-wrap items-center justify-between gap-2">
            <h2 className="m-0 text-base font-semibold text-[#0b2d25]">
              Barra
            </h2>
            <div
              role="group"
              aria-label="Diseño de la barra"
              className="inline-flex flex-wrap gap-1 rounded-lg bg-[#e8efeb] p-0.5">
              {BAR_STYLES.map(({ value, label }) => (
                <button
                  type="button"
                  key={value}
                  aria-pressed={barStyle === value}
                  onClick={() => setBarStyle(value)}
                  className="min-h-8 rounded-md px-2.5 text-xs font-semibold text-[#345548] focus-visible:outline-2 focus-visible:outline-emerald-700 aria-pressed:bg-white aria-pressed:text-[#072e27] aria-pressed:shadow-xs">
                  {label}
                </button>
              ))}
            </div>
          </div>
          <OperabilityDemoCard percentage={percentage} variant={barStyle} />
        </section>
        <section className="grid min-w-0 grid-rows-[auto_1fr] gap-2.5">
          <h2 className="m-0 flex min-h-9 items-center text-base font-semibold text-[#0b2d25]">
            Medidor circular
          </h2>
          <OperabilityDemoCard percentage={percentage} variant="ring" />
        </section>
      </div>
      <p className="m-0 text-sm text-slate-600">
        Al incorporar otras especialidades, el total se calculará con los pesos
        que se definan para cada una.
      </p>
    </>
  );
}
