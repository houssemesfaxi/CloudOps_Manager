"use client";

import Link from "next/link";
import { useState } from "react";
import { AlertsList } from "@/components/alerts/alerts-list";
import { StatusBadge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Select } from "@/components/ui/form";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState, LoadingState } from "@/components/ui/states";
import { useProjectOptions, useServerOptions } from "@/hooks/use-options";
import { LiveUsage } from "./live-usage";
import { ServerMetricsCard } from "./server-metrics-card";

/** /monitoring: pick a server, see its live usage, its history and its alerts. */
export function MonitoringView() {
  const [projectId, setProjectId] = useState("");
  const [chosenId, setChosenId] = useState("");
  const { projects } = useProjectOptions();
  const { servers, loading } = useServerOptions(projectId || undefined);

  // Until one is chosen: the first active server (the list is sorted by name).
  const server =
    servers.find((s) => s.id === chosenId) ??
    servers.find((s) => s.status === "ACTIVE") ??
    servers[0];

  return (
    <>
      <PageHeader
        title="Monitoring"
        description="Usage CPU/RAM simulé toutes les 30 secondes et disponibilité des serveurs."
      />

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Select
          aria-label="Projet"
          className="w-auto"
          value={projectId}
          onChange={(e) => {
            setProjectId(e.target.value);
            setChosenId("");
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
          className="w-auto min-w-56"
          value={server?.id ?? ""}
          disabled={loading || servers.length === 0}
          onChange={(e) => setChosenId(e.target.value)}
        >
          {servers.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} · {s.environment.project.name} / {s.environment.name}
            </option>
          ))}
        </Select>
        {server && (
          <>
            <StatusBadge status={server.status} />
            <Link
              href={`/servers/${server.id}`}
              className="text-sm text-primary hover:underline"
            >
              Fiche du serveur →
            </Link>
          </>
        )}
      </div>

      {loading ? (
        <LoadingState />
      ) : !server ? (
        <EmptyState
          title="Aucun serveur à surveiller"
          description="Créez un serveur depuis la page Serveurs : ses mesures arrivent dans les 30 secondes."
        />
      ) : (
        // key: everything loads again for another server or status.
        <div key={`${server.id}-${server.status}`} className="flex flex-col">
          <LiveUsage server={server} />
          <div className="mb-4">
            <ServerMetricsCard serverId={server.id} />
          </div>
          <Card title="Alertes de ce serveur">
            <AlertsList serverId={server.id} limit={5} />
          </Card>
        </div>
      )}
    </>
  );
}
