"use client";

import { useApi } from "@/hooks/use-api";
import type {
  Environment,
  Paginated,
  ProjectListItem,
  Server,
} from "@/types/api";

/**
 * Lists for the <select> pickers of the forms and filters.
 * 100 = the API maximum per page; enough for a school project.
 */

export function useProjectOptions() {
  const { data, loading } = useApi<Paginated<ProjectListItem>>("/projects", {
    query: { limit: 100, sortBy: "name", order: "asc" },
  });
  return { projects: data?.data ?? [], loading };
}

/** Environments of one project; nothing while no project is chosen. */
export function useEnvironmentOptions(projectId: string | undefined) {
  const { data, loading } = useApi<Environment[]>(
    projectId ? `/projects/${projectId}/environments` : null,
  );
  return { environments: data ?? [], loading };
}

export function useServerOptions(projectId?: string) {
  const { data, loading } = useApi<Paginated<Server>>("/servers", {
    query: { limit: 100, sortBy: "name", order: "asc", projectId },
  });
  return { servers: data?.data ?? [], loading };
}
