import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useAdminSession } from '@/hooks/auth/use-admin-session';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';

import { getSupabaseClient } from '@/lib/supabase-browser';
import { useChecklistScheduleScope } from '@/hooks/admin/use-checklist-schedule-scope';
import {
  createAdminChecklistQuestion,
  deleteAdminChecklistSchedule,
  deleteAdminChecklistWorkdayException,
  getAdminChecklistWorkdayCalendar,
  listAdminChecklistPropertyEquipmentTypeIds,
  listAdminChecklistScheduleEquipments,
  listAdminChecklistResponseFilterOptions,
  listAdminChecklistQuestions,
  listAdminChecklistResponses,
  listAdminChecklistSchedules,
  updateAdminChecklistQuestion,
  upsertAdminChecklistWorkdayConfig,
  upsertAdminChecklistWorkdayException,
  upsertAdminChecklistSchedule,
} from '@/services/admin/checklist.service';
import { listAdminEquipmentTypes } from '@/services/admin/equipment-types.service';
import { listAdminProperties } from '@/services/admin/properties.service';
import type {
  AdminChecklistQuestionRow,
  AdminChecklistResponseFilterOptions,
  AdminChecklistResponseRow,
  AdminChecklistScheduleEquipmentItem,
  AdminChecklistScheduleFrequency,
  AdminChecklistScheduleRow,
  AdminChecklistWorkdayExceptionRow,
  AdminEquipmentTypeRow,
  AdminPropertyRow,
} from '@/types/admin';

const RESPONSE_PAGE_SIZE = 20;
const DEFAULT_SCHEDULE_FREQUENCY: AdminChecklistScheduleFrequency = 'DIARIA';

export type AdminChecklistTab =
  | 'responses'
  | 'questions'
  | 'schedule'
  | 'calendar';

function getTodayInLima() {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Lima',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const year = parts.find(part => part.type === 'year')?.value ?? '1970';
  const month = parts.find(part => part.type === 'month')?.value ?? '01';
  const day = parts.find(part => part.type === 'day')?.value ?? '01';

  return `${year}-${month}-${day}`;
}

function getExecutionRangeLimit(frequency: AdminChecklistScheduleFrequency) {
  switch (frequency) {
    case 'DIARIA':
      return 1;
    case 'INTERDIARIA':
      return 2;
    case 'SEMANAL':
      return 7;
    case 'QUINCENAL':
      return 15;
    case 'MENSUAL':
      return 31;
  }
}

export type ChecklistReviewStatus = 'all' | 'observed' | 'photos';

export interface QuestionGroup {
  key: string;
  systemName: string;
  equipmentName: string;
  questions: AdminChecklistQuestionRow[];
}

export function useAdminChecklist(
  activeTab: AdminChecklistTab,
  property?: AdminPropertyRow,
) {
  const { user } = useAdminSession();
  const includeLocation = !!user?.is_active && user.role === 'SUPERADMIN';
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  // Helper to update URL params
  const updateUrlParams = useCallback(
    (updates: Record<string, string | number | null>) => {
      const params = new URLSearchParams(searchParams.toString());
      Object.entries(updates).forEach(([key, value]) => {
        if (value === null || value === '' || value === undefined) {
          params.delete(key);
        } else {
          params.set(key, String(value));
        }
      });
      router.replace(`${pathname}?${params.toString()}`, { scroll: false });
    },
    [pathname, router, searchParams],
  );

  const [properties, setProperties] = useState<AdminPropertyRow[]>([]);
  const [equipmentTypes, setEquipmentTypes] = useState<AdminEquipmentTypeRow[]>(
    [],
  );
  const [selectedEquipmentType, setSelectedEquipmentType] = useState('');
  const [selectedQuestionEquipmentType, setSelectedQuestionEquipmentType] =
    useState('');
  const [questions, setQuestions] = useState<AdminChecklistQuestionRow[]>([]);
  const [responses, setResponses] = useState<AdminChecklistResponseRow[]>([]);
  const [schedules, setSchedules] = useState<AdminChecklistScheduleRow[]>([]);
  const selectedScheduleProperty = property?.id ?? '';
  const selectedScheduleEquipmentType = searchParams.get('schedEqType') ?? '';
  const { scheduleScope, retryScheduleScope } = useChecklistScheduleScope(
    activeTab === 'schedule' ? selectedScheduleProperty : '',
    selectedScheduleEquipmentType,
  );
  const selectedSchedule =
    scheduleScope?.rule.status === 'ready' ? scheduleScope.rule.value : null;
  const appliedSchedule = useRef<string | null>(null);
  const [scheduleFrequency, setScheduleFrequency] =
    useState<AdminChecklistScheduleFrequency>(DEFAULT_SCHEDULE_FREQUENCY);
  const [scheduleOccurrencesPerDay, setScheduleOccurrencesPerDay] =
    useState('1');
  const [scheduleWindowStart, setScheduleWindowStart] = useState('08:00');
  const [scheduleWindowEnd, setScheduleWindowEnd] = useState('18:00');
  const [scheduleStartDate, setScheduleStartDate] = useState('');
  const [scheduleEndDate, setScheduleEndDate] = useState('');
  const [scheduleIsActive, setScheduleIsActive] = useState(true);
  const [scheduleWorkDays, setScheduleWorkDays] = useState<number[]>([]);
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [scheduleEquipments, setScheduleEquipments] = useState<
    AdminChecklistScheduleEquipmentItem[]
  >([]);
  const [scheduleEquipmentTypeIds, setScheduleEquipmentTypeIds] = useState<
    string[]
  >([]);
  const [loadingScheduleEquipmentTypes, setLoadingScheduleEquipmentTypes] =
    useState(false);
  const [loadingScheduleEquipments, setLoadingScheduleEquipments] =
    useState(false);
  const [expandedResponseId, setExpandedResponseId] = useState<string | null>(
    null,
  );
  const [expandedQuestionGroups, setExpandedQuestionGroups] = useState<
    Record<string, boolean>
  >({});
  const [responsePage, setResponsePage] = useState(1);
  const [responseSearch, setResponseSearch] = useState('');
  const [selectedBuildingName, setSelectedBuildingName] = useState('');
  const [responseReviewStatus, setResponseReviewStatus] =
    useState<ChecklistReviewStatus>('all');
  const [responseFilterOptions, setResponseFilterOptions] =
    useState<AdminChecklistResponseFilterOptions>({
      buildings: [],
    });
  const [responseTotal, setResponseTotal] = useState(0);
  const [savingQuestionId, setSavingQuestionId] = useState<string | null>(null);
  const [creatingQuestion, setCreatingQuestion] = useState(false);
  const [calendarWorkDays, setCalendarWorkDays] = useState<number[]>([
    1, 2, 3, 4, 5,
  ]);
  const [calendarExceptions, setCalendarExceptions] = useState<
    AdminChecklistWorkdayExceptionRow[]
  >([]);
  const [calendarExceptionDate, setCalendarExceptionDate] = useState('');
  const [calendarExceptionDescription, setCalendarExceptionDescription] =
    useState('');
  const [calendarExceptionIsWorkingDay, setCalendarExceptionIsWorkingDay] =
    useState(false);
  const [savingCalendar, setSavingCalendar] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const deferredResponseSearch = useDeferredValue(responseSearch);
  const responseSystemId = searchParams.get('specialty') || '';
  const responseEquipmentTypeIds = useMemo(
    () => responseSystemId
      ? equipmentTypes.filter(type => type.systemId === responseSystemId).map(type => type.id)
      : undefined,
    [equipmentTypes, responseSystemId],
  );

  // Synchronize URL search params to React state (handles back/forward navigation)
  useEffect(() => {
    const eqType = searchParams.get('eqType') || '';
    if (eqType !== selectedEquipmentType) {
      setSelectedEquipmentType(eqType);
    }

    const questionEqType = searchParams.get('questionEqType') || '';
    if (questionEqType !== selectedQuestionEquipmentType) {
      setSelectedQuestionEquipmentType(questionEqType);
    }

    const rawPageVal = Number(searchParams.get('page') || '1');
    const pageVal =
      Number.isInteger(rawPageVal) && rawPageVal > 0 ? rawPageVal : 1;
    if (pageVal !== responsePage) {
      setResponsePage(pageVal);
    }

    const searchVal = searchParams.get('search') || '';
    if (searchVal !== responseSearch) {
      setResponseSearch(searchVal);
    }

    const buildingVal = searchParams.get('building') || '';
    if (buildingVal !== selectedBuildingName) {
      setSelectedBuildingName(buildingVal);
    }

    const reviewStatusVal =
      (searchParams.get('status') as ChecklistReviewStatus) || 'all';
    if (reviewStatusVal !== responseReviewStatus) {
      setResponseReviewStatus(reviewStatusVal);
    }

  }, [
    responsePage,
    responseReviewStatus,
    responseSearch,
    searchParams,
    selectedBuildingName,
    selectedEquipmentType,
    selectedQuestionEquipmentType,
  ]);

  // Synchronize debounced search text back to URL
  useEffect(() => {
    if (activeTab !== 'responses') return;

    const urlSearch = searchParams.get('search') || '';
    if (deferredResponseSearch !== urlSearch) {
      updateUrlParams({ search: deferredResponseSearch, page: 1 });
    }
  }, [activeTab, deferredResponseSearch, searchParams, updateUrlParams]);

  useEffect(() => {
    let isMounted = true;

    async function loadCatalogs() {
      try {
        const supabase = getSupabaseClient();
        const [
          propertyResult,
          equipmentResult,
          scheduleResult,
          calendarResult,
        ] = await Promise.all([
          property ? Promise.resolve([]) : listAdminProperties(supabase),
          listAdminEquipmentTypes(supabase),
          activeTab === 'schedule'
            ? listAdminChecklistSchedules(supabase, property)
            : Promise.resolve([]),
          activeTab === 'calendar'
            ? getAdminChecklistWorkdayCalendar(supabase)
            : Promise.resolve(null),
        ]);

        if (isMounted) {
          setProperties(propertyResult);
          setEquipmentTypes(equipmentResult);
          setSchedules(scheduleResult);
          if (calendarResult) {
            setCalendarWorkDays(calendarResult.config.work_days);
            setCalendarExceptions(calendarResult.exceptions);
          }
        }
      } catch (error) {
        if (isMounted) {
          setErrorMessage(
            error instanceof Error
              ? error.message
              : 'No se pudieron cargar los catalogos de checklist',
          );
        }
      }
    }

    void loadCatalogs();

    return () => {
      isMounted = false;
    };
  }, [activeTab, property]);

  useEffect(() => {
    if (!scheduleScope) {
      appliedSchedule.current = null;
      return;
    }
    if (scheduleScope.rule.status !== 'ready') return;
    const currentSchedule = selectedSchedule;
    const ruleKey = JSON.stringify([
      selectedScheduleProperty,
      selectedScheduleEquipmentType,
      currentSchedule,
    ]);
    if (appliedSchedule.current === ruleKey) return;
    appliedSchedule.current = ruleKey;

    setScheduleFrequency(
      currentSchedule?.frequency ?? DEFAULT_SCHEDULE_FREQUENCY,
    );
    setScheduleOccurrencesPerDay(
      currentSchedule ? String(currentSchedule.occurrences_per_day) : '1',
    );
    setScheduleWindowStart(
      (currentSchedule?.window_start ?? '08:00').slice(0, 5),
    );
    setScheduleWindowEnd((currentSchedule?.window_end ?? '18:00').slice(0, 5));
    setScheduleStartDate(currentSchedule?.start_date ?? '');
    setScheduleEndDate(currentSchedule?.end_date ?? '');
    setScheduleIsActive(currentSchedule?.is_active ?? true);
    setScheduleWorkDays(currentSchedule?.work_days ?? []);
  }, [scheduleScope, selectedSchedule, selectedScheduleEquipmentType, selectedScheduleProperty]);

  useEffect(() => {
    let isMounted = true;

    async function loadResponseFilterOptions() {
      if (activeTab !== 'responses') return;

      try {
        const supabase = getSupabaseClient();
        const result = await listAdminChecklistResponseFilterOptions(supabase, {
          equipamentoId: selectedEquipmentType || undefined,
          equipmentTypeIds: responseEquipmentTypeIds,
        });

        if (isMounted) setResponseFilterOptions(result);
      } catch (error) {
        if (isMounted) {
          setErrorMessage(
            error instanceof Error
              ? error.message
              : 'No se pudieron cargar los filtros de checklist',
          );
        }
      }
    }

    void loadResponseFilterOptions();

    return () => {
      isMounted = false;
    };
  }, [activeTab, responseEquipmentTypeIds, selectedEquipmentType]);

  useEffect(() => {
    let isMounted = true;

    async function loadChecklistData() {
      if (activeTab === 'schedule') {
        setIsLoading(false);
        return;
      }

      try {
        setIsLoading(true);
        setErrorMessage(null);
        setSuccessMessage(null);
        const supabase = getSupabaseClient();

        if (activeTab === 'questions') {
          const questionResult = await listAdminChecklistQuestions(
            supabase,
            selectedQuestionEquipmentType || undefined,
          );

          if (isMounted) setQuestions(questionResult);
          return;
        }

        const responseResult = await listAdminChecklistResponses(supabase, {
          page: responsePage,
          pageSize: RESPONSE_PAGE_SIZE,
          equipamentoId: selectedEquipmentType || undefined,
          equipmentTypeIds: responseEquipmentTypeIds,
          buildingName: selectedBuildingName || undefined,
          search: deferredResponseSearch || undefined,
          reviewStatus:
            responseReviewStatus === 'all' ? undefined : responseReviewStatus,
        }, includeLocation);

        if (isMounted) {
          setResponses(responseResult.items);
          setResponseTotal(responseResult.total);
          setExpandedResponseId(null);
        }
      } catch (error) {
        if (isMounted) {
          setErrorMessage(
            error instanceof Error
              ? error.message
              : 'No se pudo cargar la informacion de checklist',
          );
        }
      } finally {
        if (isMounted) setIsLoading(false);
      }
    }

    void loadChecklistData();

    return () => {
      isMounted = false;
    };
  }, [
    activeTab,
    includeLocation,
    deferredResponseSearch,
    responseEquipmentTypeIds,
    selectedQuestionEquipmentType,
    responsePage,
    responseReviewStatus,
    selectedBuildingName,
    selectedEquipmentType,
  ]);

  const responseTotalPages = useMemo(
    () => Math.max(1, Math.ceil(responseTotal / RESPONSE_PAGE_SIZE)),
    [responseTotal],
  );

  const groupedQuestions = useMemo<QuestionGroup[]>(() => {
    const groups = new Map<string, QuestionGroup>();

    questions.forEach(question => {
      const key = `${question.systemName}::${question.equipmentName}`;
      const current = groups.get(key) ?? {
        key,
        systemName: question.systemName,
        equipmentName: question.equipmentName,
        questions: [],
      };

      current.questions.push(question);
      groups.set(key, current);
    });

    return Array.from(groups.values()).sort((a, b) => {
      const systemCompare = a.systemName.localeCompare(b.systemName, 'es');
      if (systemCompare !== 0) return systemCompare;
      return a.equipmentName.localeCompare(b.equipmentName, 'es');
    });
  }, [questions]);

  const checklistMetrics = useMemo(() => {
    const observedResponses = responses.filter(
      response => (response.total_observed ?? 0) > 0,
    ).length;
    const totalPhotos = responses.reduce(
      (sum, response) => sum + (response.total_photos ?? 0),
      0,
    );
    const activeQuestions = questions.filter(
      question => question.activa === true,
    ).length;

    return {
      responseTotal,
      observedResponses,
      totalPhotos,
      activeQuestions,
      inactiveQuestions: questions.length - activeQuestions,
    };
  }, [questions, responseTotal, responses]);

  const scheduleMetrics = useMemo(() => {
    const activeSchedules = schedules.filter(item => item.is_active).length;

    return {
      total: schedules.length,
      active: activeSchedules,
      inactive: schedules.length - activeSchedules,
      unconfiguredScopes: Math.max(
        0,
        properties.length * equipmentTypes.length - schedules.length,
      ),
    };
  }, [equipmentTypes.length, properties.length, schedules]);

  useEffect(() => {
    let isMounted = true;

    async function loadScheduleEquipmentTypes() {
      if (!selectedScheduleProperty) {
        setScheduleEquipmentTypeIds([]);
        setLoadingScheduleEquipmentTypes(false);
        return;
      }

      try {
        setLoadingScheduleEquipmentTypes(true);
        const supabase = getSupabaseClient();
        const result = await listAdminChecklistPropertyEquipmentTypeIds(
          supabase,
          selectedScheduleProperty,
        );

        if (isMounted) setScheduleEquipmentTypeIds(result);
      } catch (error) {
        if (isMounted) {
          setScheduleEquipmentTypeIds([]);
          setErrorMessage(
            error instanceof Error
              ? error.message
              : 'No se pudieron cargar los tipos de activo del inmueble',
          );
        }
      } finally {
        if (isMounted) setLoadingScheduleEquipmentTypes(false);
      }
    }

    void loadScheduleEquipmentTypes();

    return () => {
      isMounted = false;
    };
  }, [selectedScheduleProperty]);

  useEffect(() => {
    let isMounted = true;

    async function loadScheduleEquipments() {
      if (!selectedScheduleProperty || !selectedScheduleEquipmentType) {
        setScheduleEquipments([]);
        setLoadingScheduleEquipments(false);
        return;
      }

      try {
        setLoadingScheduleEquipments(true);
        const supabase = getSupabaseClient();
        const result = await listAdminChecklistScheduleEquipments(supabase, {
          propertyId: selectedScheduleProperty,
          equipamentoId: selectedScheduleEquipmentType,
        });

        if (isMounted) setScheduleEquipments(result);
      } catch (error) {
        if (isMounted) {
          setScheduleEquipments([]);
          setErrorMessage(
            error instanceof Error
              ? error.message
              : 'No se pudieron cargar los activos del inmueble',
          );
        }
      } finally {
        if (isMounted) setLoadingScheduleEquipments(false);
      }
    }

    void loadScheduleEquipments();

    return () => {
      isMounted = false;
    };
  }, [selectedScheduleEquipmentType, selectedScheduleProperty]);

  function handleEquipmentTypeChange(value: string) {
    setSelectedEquipmentType(value);
    setResponsePage(1);
    setExpandedQuestionGroups({});
    setSuccessMessage(null);
    updateUrlParams({ eqType: value, page: 1 });
  }

  function handleResponseSystemChange(value: string) {
    setSelectedEquipmentType('');
    setResponsePage(1);
    updateUrlParams({ specialty: value, eqType: null, page: 1 });
  }

  function handleQuestionEquipmentTypeChange(value: string) {
    setSelectedQuestionEquipmentType(value);
    setExpandedQuestionGroups({});
    setSuccessMessage(null);
    updateUrlParams({ questionEqType: value });
  }

  function handleBuildingNameChange(value: string) {
    setSelectedBuildingName(value);
    setResponsePage(1);
    updateUrlParams({ building: value, page: 1 });
  }

  function handleResponseSearchChange(value: string) {
    setResponseSearch(value);
    setResponsePage(1);
  }

  function handleResponseReviewStatusChange(value: string) {
    setResponseReviewStatus(value as ChecklistReviewStatus);
    setResponsePage(1);
    updateUrlParams({ status: value, page: 1 });
  }

  function updateScheduleSelection(equipamentoId: string) {
    const url = new URL(window.location.href);
    if (equipamentoId) url.searchParams.set('schedEqType', equipamentoId);
    else url.searchParams.delete('schedEqType');
    if (url.href !== window.location.href) {
      window.history.replaceState(null, '', url);
    }
  }

  function handleSelectSchedule(schedule: AdminChecklistScheduleRow) {
    setSuccessMessage(null);
    if (schedule.property_id === property?.id) {
      updateScheduleSelection(schedule.equipamento_id);
    }
  }

  function handleCreateScheduleDraft() {
    setScheduleFrequency(DEFAULT_SCHEDULE_FREQUENCY);
    setScheduleOccurrencesPerDay('1');
    setScheduleWindowStart('08:00');
    setScheduleWindowEnd('18:00');
    setScheduleStartDate('');
    setScheduleEndDate('');
    setScheduleIsActive(true);
    setScheduleWorkDays([]);
    setScheduleEquipments([]);
    setSuccessMessage(null);
    updateScheduleSelection('');
  }

  function handleClearScheduleSelection() {
    setScheduleEquipments([]);
    setSuccessMessage(null);
    updateScheduleSelection('');
  }

  async function refreshSchedules() {
    const supabase = getSupabaseClient();
    const result = await listAdminChecklistSchedules(supabase, property);
    setSchedules(result);
  }

  async function refreshQuestions() {
    const supabase = getSupabaseClient();
    const result = await listAdminChecklistQuestions(
      supabase,
      selectedQuestionEquipmentType || undefined,
    );
    setQuestions(result);
  }

  async function refreshCalendar() {
    const supabase = getSupabaseClient();
    const result = await getAdminChecklistWorkdayCalendar(supabase);
    setCalendarWorkDays(result.config.work_days);
    setCalendarExceptions(result.exceptions);
  }

  async function handleSaveSchedule() {
    if (!property || savingSchedule) return;

    try {
      setSavingSchedule(true);
      setErrorMessage(null);
      setSuccessMessage(null);

      if (!selectedScheduleProperty || !selectedScheduleEquipmentType) {
        throw new Error('Selecciona un inmueble y un tipo de activo.');
      }
      if (scheduleScope?.rule.status !== 'ready') {
        throw new Error('Verifica la regla del inmueble antes de guardar.');
      }

      const occurrencesPerDay = Number(scheduleOccurrencesPerDay);
      if (
        !Number.isInteger(occurrencesPerDay) ||
        occurrencesPerDay < 1 ||
        occurrencesPerDay > 24
      ) {
        throw new Error('Las veces máximas por activo deben ser entre 1 y 24.');
      }

      if (scheduleWindowStart >= scheduleWindowEnd) {
        throw new Error('La hora de inicio debe ser menor que la hora final.');
      }

      const executionRangeDays = getExecutionRangeLimit(scheduleFrequency);

      if (
        scheduleStartDate &&
        scheduleEndDate &&
        scheduleStartDate > scheduleEndDate
      ) {
        throw new Error(
          'La fecha de inicio no puede ser mayor a la fecha fin.',
        );
      }

      const supabase = getSupabaseClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user?.id) {
        throw new Error('No se pudo identificar al usuario actual.');
      }

      const availableEquipments = await listAdminChecklistScheduleEquipments(
        supabase,
        {
          propertyId: selectedScheduleProperty,
          equipamentoId: selectedScheduleEquipmentType,
        },
      );

      if (availableEquipments.length === 0) {
        throw new Error(
          'No hay activos de ese tipo en el inmueble seleccionado. No se puede crear la programación.',
        );
      }

      await upsertAdminChecklistSchedule(supabase, {
        propertyId: selectedScheduleProperty,
        equipamentoId: selectedScheduleEquipmentType,
        frequency: scheduleFrequency,
        occurrencesPerDay,
        executionRangeDays,
        windowStart: `${scheduleWindowStart}:00`,
        windowEnd: `${scheduleWindowEnd}:00`,
        timezone: 'America/Lima',
        startDate: scheduleStartDate || getTodayInLima(),
        endDate: scheduleEndDate || null,
        isActive: scheduleIsActive,
        workDays: scheduleWorkDays.length > 0 ? scheduleWorkDays : null,
        userId: user.id,
      });

      await refreshSchedules();
      retryScheduleScope();
      setSuccessMessage('Programacion de checklist guardada correctamente.');
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'No se pudo guardar la programacion de checklist',
      );
    } finally {
      setSavingSchedule(false);
    }
  }

  async function handleDeleteSchedule() {
    if (!property || !selectedSchedule || savingSchedule) return;
    const confirmed = window.confirm(
      '¿Eliminar la programación de este tipo de activo? Los checklists realizados seguirán en el historial.',
    );
    if (!confirmed) return;

    setSavingSchedule(true);
    setErrorMessage(null);
    setSuccessMessage(null);
    try {
      await deleteAdminChecklistSchedule(
        getSupabaseClient(),
        property.id,
        selectedSchedule.id,
      );
      setSchedules(current =>
        current.filter(rule => rule.id !== selectedSchedule.id),
      );
      updateScheduleSelection('');
      setSuccessMessage('Programación eliminada.');
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : 'No se pudo eliminar la programación.',
      );
    } finally {
      setSavingSchedule(false);
    }
  }

  function toggleQuestionGroup(groupKey: string) {
    setExpandedQuestionGroups(current => ({
      ...current,
      [groupKey]: !current[groupKey],
    }));
  }

  function setAllQuestionGroupsExpanded(expanded: boolean) {
    setExpandedQuestionGroups(
      Object.fromEntries(groupedQuestions.map(group => [group.key, expanded])),
    );
  }

  function updateQuestionDraft(
    questionId: string,
    patch: Partial<
      Pick<
        AdminChecklistQuestionRow,
        'pregunta' | 'orden' | 'activa' | 'ponderado'
      >
    >,
  ) {
    setQuestions(current =>
      current.map(question =>
        question.id === questionId ? { ...question, ...patch } : question,
      ),
    );
  }

  async function handleSaveQuestion(question: AdminChecklistQuestionRow) {
    try {
      setSavingQuestionId(question.id);
      setErrorMessage(null);
      setSuccessMessage(null);
      const weight =
        typeof question.ponderado === 'string'
          ? Number(question.ponderado)
          : question.ponderado;

      if (
        question.activa &&
        (typeof weight !== 'number' || !Number.isFinite(weight) || weight <= 0)
      ) {
        throw new Error(
          'Las preguntas activas deben tener un ponderado mayor a cero.',
        );
      }
      const supabase = getSupabaseClient();
      await updateAdminChecklistQuestion(supabase, {
        id: question.id,
        pregunta: question.pregunta,
        orden: question.orden ?? 1,
        activa: question.activa === true,
        ponderado: question.ponderado,
      });
      setSuccessMessage('Pregunta actualizada correctamente.');
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'No se pudo guardar la pregunta de checklist',
      );
    } finally {
      setSavingQuestionId(null);
    }
  }

  async function handleCreateQuestion(input: {
    pregunta: string;
    orden: string;
    ponderado: string;
    activa: boolean;
  }): Promise<boolean> {
    try {
      setCreatingQuestion(true);
      setErrorMessage(null);
      setSuccessMessage(null);

      if (!selectedQuestionEquipmentType) {
        throw new Error(
          'Selecciona un tipo de activo antes de crear una pregunta.',
        );
      }

      await createAdminChecklistQuestion(getSupabaseClient(), {
        equipamentoId: selectedQuestionEquipmentType,
        pregunta: input.pregunta,
        orden: Number(input.orden),
        ponderado: Number(input.ponderado),
        activa: input.activa,
      });
      await refreshQuestions();
      setSuccessMessage('Pregunta creada correctamente.');
      return true;
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'No se pudo crear la pregunta de checklist',
      );
      return false;
    } finally {
      setCreatingQuestion(false);
    }
  }

  function toggleCalendarWorkDay(day: number) {
    setCalendarWorkDays(current => {
      if (current.includes(day)) {
        return current.filter(item => item !== day);
      }

      return [...current, day].sort((a, b) => a - b);
    });
    setSuccessMessage(null);
  }

  async function handleSaveCalendarWorkDays() {
    try {
      setSavingCalendar(true);
      setErrorMessage(null);
      setSuccessMessage(null);

      if (calendarWorkDays.length === 0) {
        throw new Error('Selecciona al menos un dia laborable semanal.');
      }

      const supabase = getSupabaseClient();
      await upsertAdminChecklistWorkdayConfig(supabase, calendarWorkDays);
      await refreshCalendar();
      setSuccessMessage('Calendario laborable global guardado correctamente.');
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'No se pudo guardar el calendario laborable',
      );
    } finally {
      setSavingCalendar(false);
    }
  }

  async function handleSaveCalendarException() {
    try {
      setSavingCalendar(true);
      setErrorMessage(null);
      setSuccessMessage(null);

      if (!calendarExceptionDate) {
        throw new Error('Selecciona una fecha para la excepcion.');
      }

      const supabase = getSupabaseClient();
      await upsertAdminChecklistWorkdayException(supabase, {
        exceptionDate: calendarExceptionDate,
        description: calendarExceptionDescription.trim() || null,
        isWorkingDay: calendarExceptionIsWorkingDay,
      });
      await refreshCalendar();
      setCalendarExceptionDate('');
      setCalendarExceptionDescription('');
      setCalendarExceptionIsWorkingDay(false);
      setSuccessMessage('Excepcion del calendario guardada correctamente.');
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'No se pudo guardar la excepcion del calendario',
      );
    } finally {
      setSavingCalendar(false);
    }
  }

  async function handleDeleteCalendarException(exceptionId: string) {
    try {
      setSavingCalendar(true);
      setErrorMessage(null);
      setSuccessMessage(null);

      const supabase = getSupabaseClient();
      await deleteAdminChecklistWorkdayException(supabase, exceptionId);
      await refreshCalendar();
      setSuccessMessage('Excepcion del calendario eliminada correctamente.');
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'No se pudo eliminar la excepcion del calendario',
      );
    } finally {
      setSavingCalendar(false);
    }
  }

  return {
    properties,
    equipmentTypes,
    selectedEquipmentType,
    handleEquipmentTypeChange,
    responseSystemId,
    responseEquipmentTypeIds,
    handleResponseSystemChange,
    selectedQuestionEquipmentType,
    handleQuestionEquipmentTypeChange,
    responses,
    responseSearch,
    handleResponseSearchChange,
    selectedBuildingName,
    handleBuildingNameChange,
    responseFilterOptions,
    responseReviewStatus,
    handleResponseReviewStatusChange,
    responsePage,
    setResponsePage: (newPage: number) => {
      setResponsePage(newPage);
      updateUrlParams({ page: newPage });
    },
    responseTotal,
    responseTotalPages,
    checklistMetrics,
    schedules,
    scheduleMetrics,
    selectedSchedule,
    scheduleEquipments,
    scheduleEquipmentTypeIds,
    loadingScheduleEquipmentTypes,
    loadingScheduleEquipments,
    scheduleScope,
    retryScheduleScope,
    selectedScheduleProperty,
    selectedScheduleEquipmentType,
    setSelectedScheduleEquipmentType: updateScheduleSelection,
    scheduleFrequency,
    setScheduleFrequency,
    scheduleExecutionRangeLimit: getExecutionRangeLimit(scheduleFrequency),
    scheduleOccurrencesPerDay,
    setScheduleOccurrencesPerDay,
    scheduleExecutionRangeDays: String(
      getExecutionRangeLimit(scheduleFrequency),
    ),
    scheduleWindowStart,
    setScheduleWindowStart,
    scheduleWindowEnd,
    setScheduleWindowEnd,
    scheduleStartDate,
    setScheduleStartDate,
    scheduleEndDate,
    setScheduleEndDate,
    scheduleIsActive,
    setScheduleIsActive,
    scheduleWorkDays,
    setScheduleWorkDays,
    toggleScheduleWorkDay: (day: number) => {
      setScheduleWorkDays(prev =>
        prev.includes(day)
          ? prev.filter(d => d !== day)
          : [...prev, day].sort((a, b) => a - b),
      );
    },
    savingSchedule,
    handleSelectSchedule,
    handleCreateScheduleDraft,
    handleClearScheduleSelection,
    handleSaveSchedule,
    handleDeleteSchedule,
    expandedResponseId,
    setExpandedResponseId,
    questions,
    groupedQuestions,
    expandedQuestionGroups,
    toggleQuestionGroup,
    setAllQuestionGroupsExpanded,
    updateQuestionDraft,
    handleSaveQuestion,
    savingQuestionId,
    handleCreateQuestion,
    creatingQuestion,
    calendarWorkDays,
    toggleCalendarWorkDay,
    handleSaveCalendarWorkDays,
    calendarExceptions,
    calendarExceptionDate,
    setCalendarExceptionDate,
    calendarExceptionDescription,
    setCalendarExceptionDescription,
    calendarExceptionIsWorkingDay,
    setCalendarExceptionIsWorkingDay,
    handleSaveCalendarException,
    handleDeleteCalendarException,
    savingCalendar,
    isLoading,
    errorMessage,
    successMessage,
  };
}
