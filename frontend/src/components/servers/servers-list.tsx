"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form";
import { PageHeader } from "@/components/ui/page-header";
import { Pagination } from "@/components/ui/pagination";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/states";
import { Table, TBody, Td, Th, THead, Tr } from "@/components/ui/table";
import { useApi } from "@/hooks/use-api";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useEnvironmentOptions, useProjectOptions } from "@/hooks/use-options";
import { canWrite } from "@/lib/permissions";
import type { Paginated, Server, ServerStatus } from "@/types/api";
import { ServerFormModal } from "./server-form-modal";
import { formatResources, PROVIDERS, SERVER_STATUSES } from "./server-labels";

const SORTS = [
  { value: "createdAt:desc", label: "Plus récents" },
  { value: "name:asc", label: "Nom (A → Z)" },
  { value: "provider:asc", label: "Fournisseur" },
  { value: "region:asc", label: "Région" },
  { value: "status:asc", label: "Statut" },
];

/** GET /servers with search, filters, sort and pagination (RF-SRV-2). */
export function ServersList() {
  const router = useRouter();
  const { user } = useAuth();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<ServerStatus | "">("");
  const [provider, setProvider] = useState("");
  const [projectId, setProjectId] = useState("");
  const [environmentId, setEnvironmentId] = useState("");
  const [sort, setSort] = useState(SORTS[0].value);
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const debouncedSearch = useDebouncedValue(search);
  const { projects } = useProjectOptions();
  const { environments } = useEnvironmentOptions(projectId || undefined);
  const [sortBy, order] = sort.split(":");

  const { data, error, loading, reload } = useApi<Paginated<Server>>(
    "/servers",
    {
      query: {
        page,
        limit: 10,
        search: debouncedSearch,
        status,
        provider,
        projectId,
        environmentId,
        sortBy,
        order,
      },
    },
  );

  /** Every filter change goes back to page 1. */
  const filter =
    <T,>(setter: (v: T) => void) =>
    (value: T) => {
      setter(value);
      setPage(1);
    };
  const filtered = Boolean(
    search || status || provider || projectId || environmentId,
  );

  return (
    <>
      <PageHeader
        title="Serveurs"
        description="Serveurs VPS / VM par projet et environnement."
        actions={
          canWrite(user?.role) && (
            <Button onClick={() => setCreating(true)}>Nouveau serveur</Button>
          )
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Input
          type="search"
          placeholder="Nom ou adresse IP…"
          aria-label="Rechercher"
          className="max-w-xs"
          value={search}
          onChange={(e) => filter(setSearch)(e.target.value)}
        />
        <Select
          aria-label="Statut"
          className="w-auto"
          value={status}
          onChange={(e) => filter(setStatus)(e.target.value as ServerStatus)}
        >
          <option value="">Tous les statuts</option>
          {SERVER_STATUSES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </Select>
        <Select
          aria-label="Fournisseur"
          className="w-auto"
          value={provider}
          onChange={(e) => filter(setProvider)(e.target.value)}
        >
          <option value="">Tous les fournisseurs</option>
          {PROVIDERS.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </Select>
        <Select
          aria-label="Projet"
          className="w-auto"
          value={projectId}
          onChange={(e) => {
            filter(setProjectId)(e.target.value);
            setEnvironmentId("");
          }}
        >
          <option value="">Tous les projets</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </Select>
        {projectId && (
          <Select
            aria-label="Environnement"
            className="w-auto"
            value={environmentId}
            onChange={(e) => filter(setEnvironmentId)(e.target.value)}
          >
            <option value="">Tous les environnements</option>
            {environments.map((env) => (
              <option key={env.id} value={env.id}>
                {env.name}
              </option>
            ))}
          </Select>
        )}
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
          title="Aucun serveur"
          description={
            filtered
              ? "Aucun serveur ne correspond aux filtres."
              : "Ajoutez un premier serveur. Il faut d’abord un projet avec au moins un environnement."
          }
        />
      ) : (
        <div className="flex flex-col gap-4">
          <Table>
            <THead>
              <Tr>
                <Th>Serveur</Th>
                <Th>Statut</Th>
                <Th>Fournisseur</Th>
                <Th>Ressources</Th>
                <Th>Projet · environnement</Th>
                <Th>Apps</Th>
              </Tr>
            </THead>
            <TBody>
              {data.data.map((s) => (
                <Tr key={s.id}>
                  <Td>
                    <Link
                      href={`/servers/${s.id}`}
                      className="font-medium text-primary hover:underline"
                    >
                      {s.name}
                    </Link>
                    <p className="font-mono text-xs text-muted-foreground">
                      {s.ipAddress ?? "pas d’IP"}
                    </p>
                  </Td>
                  <Td>
                    <StatusBadge status={s.status} />
                  </Td>
                  <Td className="whitespace-nowrap">
                    {s.provider}
                    <p className="text-xs text-muted-foreground">{s.region}</p>
                  </Td>
                  <Td className="whitespace-nowrap text-muted-foreground">
                    {formatResources(s)}
                  </Td>
                  <Td className="whitespace-nowrap">
                    <Link
                      href={`/projects/${s.environment.project.id}`}
                      className="hover:underline"
                    >
                      {s.environment.project.name}
                    </Link>
                    <span className="ml-2">
                      <StatusBadge status={s.environment.type} />
                    </span>
                    <p className="text-xs text-muted-foreground">
                      {s.environment.name}
                    </p>
                  </Td>
                  <Td className="tabular-nums">{s._count.applications}</Td>
                </Tr>
              ))}
            </TBody>
          </Table>
          <Pagination meta={data.meta} onPageChange={setPage} />
        </div>
      )}

      {creating && (
        <ServerFormModal
          onClose={() => setCreating(false)}
          onSaved={(s) => router.push(`/servers/${s.id}`)}
        />
      )}
    </>
  );
}
