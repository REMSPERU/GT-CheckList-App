import { getSupabaseClient } from '@/lib/supabase-browser';
import { responseSearchTerm } from '@/services/admin/checklist.service';
interface ResponseScope {
  equipamentoId?: string | null;
  equipmentTypeIds?: string[] | null;
}

export function portfolioStaff(technician: boolean, signal: AbortSignal) {
  return getSupabaseClient()
    .rpc(
      technician
        ? 'checklist_portfolio_technicians'
        : 'checklist_portfolio_auditors',
    )
    .abortSignal(AbortSignal.any([signal, AbortSignal.timeout(20000)]));
}

export function closureDates(propertyId: string, signal: AbortSignal) {
  return getSupabaseClient()
    .rpc('get_property_checklist_closure_dates', { p_property: propertyId })
    .abortSignal(signal);
}

interface ActivityFilters {
  fromDay: string;
  toDay: string;
  submittedHour: number | null;
  submittedDay: string;
  selectedBuildingName: string;
  responseScope: ResponseScope;
  responseReviewStatus: string;
  responseSearch: string;
}

export function responseActivity(
  filters: ActivityFilters,
  signal: AbortSignal,
) {
  const {
    fromDay,
    toDay,
    submittedHour,
    submittedDay,
    selectedBuildingName,
    responseScope,
    responseReviewStatus,
    responseSearch,
  } = filters;
  return getSupabaseClient()
    .rpc('checklist_response_activity', {
      p_from: fromDay || null,
      p_to: toDay || null,
      p_repeats: true,
      p_hour: submittedHour,
      p_day: submittedDay || null,
      p_building: selectedBuildingName || null,
      p_types: responseScope.equipamentoId
        ? [responseScope.equipamentoId]
        : (responseScope.equipmentTypeIds ?? null),
      p_review: responseReviewStatus === 'all' ? null : responseReviewStatus,
      p_search: responseSearchTerm(responseSearch) || null,
    })
    .abortSignal(signal);
}

export function portfolioHistory(
  from: string,
  to: string,
  technicians: string[],
  auditors: string[],
  signal: AbortSignal,
) {
  return getSupabaseClient()
    .rpc('checklist_portfolio_history', {
      p_from: from,
      p_to: to,
      p_site: null,
      ...(technicians.length && { p_technicians: technicians }),
      ...(auditors.length && { p_auditors: auditors }),
    })
    .abortSignal(AbortSignal.any([signal, AbortSignal.timeout(30000)]));
}

export function trackingInbox(read: string | undefined) {
  return getSupabaseClient().rpc('tracking_inbox', {
    p_read: read ?? null,
  });
}

export function trackingDay(day: string, signal: AbortSignal) {
  return getSupabaseClient()
    .rpc('checklist_tracking', { p_date: day })
    .abortSignal(signal);
}
