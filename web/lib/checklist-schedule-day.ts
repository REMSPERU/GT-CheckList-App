import { shiftDay, validDay, startOfFortnight } from '@/lib/checklist-period';
import type { getAdminChecklistWorkdayCalendar } from '@/services/admin/checklist.service';
import type { AdminChecklistScheduleRow } from '@/types/admin';

const cycleDays = { DIARIA: 1, INTERDIARIA: 2, SEMANAL: 7 };

function cycleBounds(
  frequency: AdminChecklistScheduleRow['frequency'],
  origin: string,
  day: string,
) {
  if (frequency === 'QUINCENAL') {
    const start = startOfFortnight(day);
    const last = new Date(
      Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)), 0),
    );
    return {
      start,
      end: start.endsWith('01')
        ? start.slice(0, 8) + '15'
        : last.toISOString().slice(0, 10),
    };
  }
  if (frequency !== 'MENSUAL') {
    const stride = cycleDays[frequency];
    const elapsed = (Date.parse(day) - Date.parse(origin)) / 86400000;
    const start = shiftDay(day, -(elapsed % stride));
    return { start, end: shiftDay(start, stride - 1) };
  }

  // Each month uses the original day, even after a shorter month.
  const [year, month] = day.split('-').map(Number);
  const target = Number(origin.slice(-2));
  function anchor(monthNumber: number) {
    const last = new Date(Date.UTC(year, monthNumber, 0));
    last.setUTCDate(Math.min(last.getUTCDate(), target));
    return last.toISOString().slice(0, 10);
  }
  const current = anchor(month);
  return day < current
    ? { start: anchor(month - 1), end: shiftDay(current, -1) }
    : { start: current, end: shiftDay(anchor(month + 1), -1) };
}

/** First and last enabled days of the cycle containing this Lima calendar day. */
export function scheduleWindow(
  rule: AdminChecklistScheduleRow,
  day: string,
  calendar: Awaited<ReturnType<typeof getAdminChecklistWorkdayCalendar>>,
): { start: string; end: string } | null {
  if (
    !rule.is_active ||
    !rule.start_date ||
    !validDay(day) ||
    day < rule.start_date ||
    (rule.end_date && day > rule.end_date)
  )
    return null;

  function enabled(date: string) {
    const exception =
      calendar.exceptions.find(
        e => e.exception_date === date && e.property_id === rule.property_id,
      ) ??
      calendar.exceptions.find(
        e => e.exception_date === date && !e.property_id,
      );
    if (exception?.property_id) return exception.is_working_day;
    if (exception?.is_working_day === false) return false;
    const weekday = new Date(date).getUTCDay() || 7;
    if (rule.work_days) return rule.work_days.includes(weekday);
    return (
      exception?.is_working_day ?? calendar.config.work_days.includes(weekday)
    );
  }

  if (!enabled(day)) return null;
  const cycle = cycleBounds(rule.frequency, rule.start_date, day);
  let start = cycle.start < rule.start_date ? rule.start_date : cycle.start;
  // Historical rules store 15 even when the calendar half has 13, 14 or 16 days.
  let end =
    rule.frequency === 'QUINCENAL'
      ? cycle.end
      : shiftDay(start, rule.execution_range_days - 1);
  if (end > cycle.end) end = cycle.end;
  if (rule.end_date && end > rule.end_date) end = rule.end_date;
  if (day > end) return null;

  while (start < day && !enabled(start)) start = shiftDay(start, 1);
  while (end > day && !enabled(end)) end = shiftDay(end, -1);
  return { start, end };
}
