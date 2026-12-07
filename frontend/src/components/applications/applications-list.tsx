"use client";

import { useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { APPLICATION_STATUSES } from "@/components/servers/server-labels";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { useApi } from "@/hooks/use-api";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useProjectOptions, useServerOptions } from "@/hooks/use-options";
import { canWrite } from "@/lib/permissions";
import type { Application, ApplicationStatus, Paginated } from "@/types/api";
import { ApplicationFormModal } from "./application-form-modal";
import { ApplicationsTable } from "./applications-table";

const SORTS = [
  { value: "createdAt:desc", label: "Plus récentes" },
  { value: "name:asc", label: "Nom (A → Z)" },
  { value: "version:desc", label: "Version" },
  { value: "status:asc", label: "Statut" },
];

/** GET /applications with search, filters, sort and pagination (RF-APP). */
export function ApplicationsList() {
  const { user } = useAuth();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<ApplicationStatus | "">("");
  const [projectId, setProjectId] = useState("");
  const [serverId, setServerId] = useState("");
  const [sort, setSort] = useState(SORTS[0].value);
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const debouncedSearch = useDebouncedValue(search);
  const { projects } = useProjectOptions();
  const { servers } = useServerOptions(projectId || undefined);
  const [sortBy, order] = sort.split(":");

  const { data, error, loading, reload } = useApi<Paginated<Application>>(
    "/applications",
    {
      query: {
        page,
        limit: 10,
        search: debouncedSearch,
        status,
        projectId,
        serverId,
        sortBy,
        order,
      },
    },
  );

  const filter =
    <T,>(setter: (v: T) => void) =>
    (value: T) => {
      setter(value);
      setPage(1);
    };
  const filtered = Boolean(search || status || projectId || serverId);

  return (
    <>
      <PageHeader
        title="Applications"
        description="Applications déployées sur les serveurs."
        actions={
          canWrite(user?.role) && (
            <Button onClick={() => setCreating(true)}>
              Nouvelle application
            </Button>
          )
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Input
          type="search"
          placeholder="Nom de l’application…"
          aria-label="Rechercher"
          className="max-w-xs"
          value={search}
          onChange={(e) => filter(setSearch)(e.target.value)}
        />
        <Select
          aria-label="Statut"
          className="w-auto"
          value={status}
          onChange={(e) =>
            filter(setStatus)(e.target.value as ApplicationStatus)
          }
        >
          <option value="">Tous les statuts</option>
          {APPLICATION_STATUSES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </Select>
        <Select
          aria-label="Projet"
          className="w-auto"
          value={projectId}
          onChange={(e) => {
            filter(setProjectId)(e.target.value);
            setServerId("");
          }}
        >
          <option value="">Tous les projets</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </Select>
        <Select
          aria-label="Serveur"
          className="w-auto"
          value={serverId}
          onChange={(e) => filter(setServerId)(e.target.value)}
        >
          <option value="">Tous les serveurs</option>
          {servers.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>
        <Select
          aria-label="Trier par"
          className="ml-auto w-auto"
          value={sort}
          onChange={(e) => filter(setSort)(e.target.value)}
        >
          {SORTS.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </Select>
      </div>

      {error ? (
        <ErrorState message={error.message} onRetry={reload} />
      ) : loading || !data ? (
        <LoadingState />
      ) : data.data.length === 0 ? (
        <EmptyState
          title="Aucune application"
          description={
            filtered
              ? "Aucune application ne correspond aux filtres."
              : "Ajoutez une première application sur un serveur."
          }
        />
      ) : (
        <div className="flex flex-col gap-4">
          <ApplicationsTable
            applications={data.data}
            role={user?.role}
            onChange={reload}
          />
          <Pagination meta={data.meta} onPageChange={setPage} />
        </div>
      )}

      {creating && (
        <ApplicationFormModal
          onClose={() => setCreating(false)}
          onSaved={() => {
            setCreating(false);
            reload();
          }}
        />
      )}
    </>
  );
}
