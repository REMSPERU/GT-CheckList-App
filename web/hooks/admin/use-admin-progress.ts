'use client';
import { useEffect, useState } from 'react';
import { request } from '@/modules/progress/repositories/request';

import type { ProgressProject, ProgressViewer } from '@/types/progress';
export function useAdminProgress() {
  const [projects, setProjects] = useState<ProgressProject[]>([]);
  const [viewers, setViewers] = useState<ProgressViewer[]>([]);
  const [isLoading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    Promise.all([
      request<{ projects: ProgressProject[] }>('/api/admin/progress/projects', {
        signal,
      }),
      request<{ viewers: ProgressViewer[] }>('/api/admin/progress/viewers', {
        signal,
      }),
    ])
      .then(([p, v]) => {
        if (signal.aborted) return;
        setProjects(p.projects);
        setViewers(v.viewers);
      })
      .catch((error: unknown) => {
        if (!signal.aborted)
          setError(
            error instanceof Error ? error.message : 'No se pudo cargar',
          );
      })
      .finally(() => {
        if (!signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);
  const saveProject = async (input: Partial<ProgressProject>) => {
    const result = await request<{ project: ProgressProject }>(
      '/api/admin/progress/projects',
      {
        method: 'POST',
        body: JSON.stringify({
          sequence_number: input.sequence_number,
          name: input.name,
          project_type: input.project_type,
          assigned_viewer_id: input.assigned_viewer_id || null,
          manager_name: input.manager_name || null,
          observations: input.observations || null,
          current_status: input.current_status || 'PLANIFICACION',
          is_active: input.is_active ?? true,
        }),
      },
    );
    setProjects(items =>
      [...items, result.project].sort(
        (a, b) => a.sequence_number - b.sequence_number,
      ),
    );
    return result.project;
  };
  const updateProject = async (id: string, input: Partial<ProgressProject>) => {
    const result = await request<{ project: ProgressProject }>(
      `/api/admin/progress/projects/${id}`,
      { method: 'PATCH', body: JSON.stringify(input) },
    );
    setProjects(items =>
      items.map(item => (item.id === id ? result.project : item)),
    );
    return result.project;
  };
  const deleteProject = async (id: string) => {
    await request(`/api/admin/progress/projects/${id}`, { method: 'DELETE' });
    setProjects(items => items.filter(item => item.id !== id));
  };
  const updateStages = async (
    project: ProgressProject,
    stages: ProgressProject['stages'],
  ) => {
    const result = await request<{ project: ProgressProject }>(
      `/api/admin/progress/projects/${project.id}/stages`,
      {
        method: 'PATCH',
        body: JSON.stringify({
          stages: (stages ?? []).map(stage => ({
            id: stage.id,
            is_completed: stage.is_completed,
          })),
        }),
      },
    );
    setProjects(items =>
      items.map(item => (item.id === project.id ? result.project : item)),
    );
  };
  const createViewer = async (display_name: string) => {
    const result = await request<{ viewer: ProgressViewer }>(
      '/api/admin/progress/viewers',
      { method: 'POST', body: JSON.stringify({ display_name }) },
    );
    setViewers(items =>
      [...items, result.viewer].sort((a, b) =>
        a.display_name.localeCompare(b.display_name),
      ),
    );
    return result.viewer;
  };
  const updateViewer = async (
    id: string,
    input: { is_active?: boolean; regenerate?: boolean },
  ) => {
    const result = await request<{ viewer: ProgressViewer }>(
      `/api/admin/progress/viewers/${id}`,
      { method: 'PATCH', body: JSON.stringify(input) },
    );
    setViewers(items =>
      items.map(item => (item.id === id ? result.viewer : item)),
    );
  };
  const deleteViewer = async (id: string) => {
    await request(`/api/admin/progress/viewers/${id}`, { method: 'DELETE' });
    setViewers(items => items.filter(item => item.id !== id));
    setProjects(items =>
      items.map(item =>
        item.assigned_viewer_id === id
          ? { ...item, assigned_viewer_id: null, assigned_viewer: null }
          : item,
      ),
    );
  };
  return {
    projects,
    viewers,
    isLoading,
    error,
    saveProject,
    updateProject,
    deleteProject,
    updateStages,
    createViewer,
    updateViewer,
    deleteViewer,
  };
}
