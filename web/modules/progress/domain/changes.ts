import type { ProgressProject } from '@/types/progress';

export function projectChanges(saved: ProgressProject, draft: ProgressProject) {
  const changes = {
    ...(draft.assigned_viewer_id !== saved.assigned_viewer_id && {
      assigned_viewer_id: draft.assigned_viewer_id,
    }),
    ...(draft.observations !== saved.observations && {
      observations: draft.observations,
    }),
    ...(draft.current_status !== saved.current_status && {
      current_status: draft.current_status,
    }),
  };
  return changes;
}

export function stageChanges(
  project: ProgressProject,
  stages: NonNullable<ProgressProject['stages']>,
) {
  return stages.filter(
    stage =>
      project.stages?.find(s => s.id === stage.id)?.is_completed !==
      stage.is_completed,
  );
}
