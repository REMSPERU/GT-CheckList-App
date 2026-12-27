'use client';

import { useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useLimaDay } from '@/hooks/use-checklist-report';
import { shiftDay, validDay } from '@/lib/checklist-period';

export function weekOf(day: string) {
  return shiftDay(day, -((new Date(day).getUTCDay() + 6) % 7));
}

export function useInspectionDates(global: boolean) {
  const params = useSearchParams();
  const today = useLimaDay();
  const [local, setLocal] = useState({ week: '', date: '' });
  const week = global ? (params.get('semana') ?? '') : local.week;
  const date = global ? (params.get('dia') ?? '') : local.date;
  const monday = weekOf(validDay(week) ? week : today);
  const sunday = shiftDay(monday, 6);
  const day = validDay(date) && date >= monday && date <= sunday ? date : '';

  function changeWeek(next: string, selected = '') {
    if (!global) {
      setLocal({ week: next, date: selected });
      return;
    }
    const url = new URL(window.location.href);
    for (const key of ['semana', 'dia', 'nueva', 'inspeccion'])
      url.searchParams.delete(key);
    if (next) url.searchParams.set('semana', next);
    if (selected) url.searchParams.set('dia', selected);
    window.history.replaceState(null, '', url);
  }
  function setDay(next: string) {
    changeWeek(next ? weekOf(next) : monday, next);
  }
  return { today, monday, sunday, day, setDay, changeWeek };
}
