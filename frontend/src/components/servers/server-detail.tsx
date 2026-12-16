"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ApplicationFormModal } from "@/components/applications/application-form-modal";
import { ApplicationsTable } from "@/components/applications/applications-table";
import { AlertRulesList } from "@/components/alerts/alert-rules-list";
import { AlertsList } from "@/components/alerts/alerts-list";
import { useAuth } from "@/components/auth/auth-provider";
import { LiveUsage } from "@/components/monitoring/live-usage";
import { ServerMetricsCard } from "@/components/monitoring/server-metrics-card";
import { StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select } from "@/components/ui/form";
import { ConfirmDialog } from "@/components/ui/modal";
import { PageHeader } from "@/components/ui/page-header";
import {
  EmptyState,
  ErrorState,
  FormError,
  LoadingState,
} from "@/components/ui/states";
import { useApi } from "@/hooks/use-api";
import { api, errorMessage } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { canWrite, isAdmin } from "@/lib/permissions";
import type { Application, Paginated, Server, ServerStatus } from "@/types/api";
import { ServerFormModal } from "./server-form-modal";
import { SERVER_STATUSES } from "./server-labels";

/** GET /servers/:id: details, live usage, status, applications. */
export function ServerDetail({ id }: { id: string }) {
  const router = useRouter();
  const { user } = useAuth();
  const role = user?.role;
  const {
    data: server,
    error,
    loading,
    reload,
  } = useApi<Server>(`/servers/${id}`);
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function changeStatus(status: ServerStatus) {
    setActionError(null);
    setBusy(true);
    try {
      await api.patch(`/servers/${id}/status`, { status });
      reload();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function confirmDelete() {
    setBusy(true);
    setActionError(null);
    try {
      await api.delete(`/servers/${id}`);
      router.push("/servers");
    } catch (err) {
      setActionError(errorMessage(err));
      setBusy(false);
    }
  }

  if (error) {
    return (
      <>
        <BackLink />
        <ErrorState
          message={
            error.status === 404 ? "Ce serveur n’existe pas." : error.message
          }
          onRetry={error.status === 404 ? undefined : reload}
        />
      </>
    );
  }
  if (loading || !server) return <LoadingState />;

  return (
    <>
      <BackLink />
      <PageHeader
        title={server.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge status={server.status} />
            <span>
              {server.provider} · {server.region}
              {server.ipAddress && (
                <span className="ml-2 font-mono">{server.ipAddress}</span>
              )}
            </span>
          </span>
        }
        actions={
          <>
            {canWrite(role) && (
              <Select
                aria-label="Changer le statut"
                className="h-10 w-auto"
                value={server.status}
                disabled={busy}
                onChange={(e) => changeStatus(e.target.value as ServerStatus)}
              >
                {SERVER_STATUSES.map((s) => (
                  <option key={s.value} value={s.value}>
                    Statut : {s.label}
                  </option>
                ))}
              </Select>
            )}
            {canWrite(role) && (
              <Button variant="secondary" onClick={() => setEditing(true)}>
                Modifier
              </Button>
            )}
            {isAdmin(role) && (
              <Button
                variant="danger"
                onClick={() => {
                  setActionError(null);
                  setDeleting(true);
                }}
              >
                Supprimer
              </Button>
            )}
          </>
        }
      />

      {!deleting && (
        <div className="mb-4">
          <FormError message={actionError} />
        </div>
      )}

      {/* key: a status change remounts it, so the figures load again at once. */}
      <LiveUsage key={server.status} server={server} />

      <div className="mb-4">
        <ServerMetricsCard key={server.status} serverId={server.id} />
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Card title="Caractéristiques" className="xl:col-span-1">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            <dt className="text-muted-foreground">Projet</dt>
            <dd>
              <Link
                href={`/projects/${server.environment.project.id}`}
                className="text-primary hover:underline"
              >
                {server.environment.project.name}
              </Link>
            </dd>
            <dt className="text-muted-foreground">Environnement</dt>
            <dd className="flex items-center gap-2">
              {server.environment.name}
              <StatusBadge status={server.environment.type} />
            </dd>
            <dt className="text-muted-foreground">vCPU</dt>
            <dd className="tabular-nums">{server.cpuCores}</dd>
            <dt className="text-muted-foreground">RAM</dt>
            <dd className="tabular-nums">{server.ramGb} Go</dd>
            <dt className="text-muted-foreground">Stockage</dt>
            <dd className="tabular-nums">{server.storageGb} Go</dd>
            <dt className="text-muted-foreground">Adresse IP</dt>
            <dd className="font-mono">{server.ipAddress ?? "—"}</dd>
            <dt className="text-muted-foreground">Créé le</dt>
            <dd>{formatDateTime(server.createdAt)}</dd>
            <dt className="text-muted-foreground">Modifié le</dt>
            <dd>{formatDateTime(server.updatedAt)}</dd>
          </dl>
        </Card>
        <div className="xl:col-span-2">
          <ServerApplications serverId={server.id} onChange={reload} />
        </div>
      </div>

      <div className="mt-4 grid gap-4">
        <Card
          title="Alertes du serveur"
          description="Incidents ouverts quand une mesure dépasse le seuil d’une règle."
        >
          <AlertsList serverId={server.id} limit={5} />
        </Card>
        <Card
          title="Règles d’alerte"
          description="Les règles de ce serveur et les règles globales (tous les serveurs)."
        >
          <AlertRulesList serverId={server.id} />
        </Card>
      </div>

      {editing && (
        <ServerFormModal
          server={server}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false);
            reload();
          }}
        />
      )}

      <ConfirmDialog
        open={deleting}
        title="Supprimer le serveur"
        danger
        confirmLabel="Supprimer"
        loading={busy}
        onConfirm={confirmDelete}
        onCancel={() => setDeleting(false)}
        message={
          <div className="flex flex-col gap-3">
            <p>
              Supprimer <strong>{server.name}</strong> ? Ses{" "}
              {server._count.applications} application(s), ses mesures et ses
              alertes seront supprimées avec lui.
            </p>
            <FormError message={actionError} />
          </div>
        }
      />
    </>
  );
}

/** Applications running on this server (GET /applications?serverId=...). */
function ServerApplications({
  serverId,
  onChange,
}: {
  serverId: string;
  onChange: () => void;
}) {
  const { user } = useAuth();
  const [adding, setAdding] = useState(false);
  const { data, error, loading, reload } = useApi<Paginated<Application>>(
    "/applications",
    { query: { serverId, limit: 100, sortBy: "name", order: "asc" } },
  );
  const changed = () => {
    reload();
    onChange(); // the server's application counter changes too
  };

  return (
    <Card
      title="Applications"
      description="Les applications prennent l’environnement du serveur."
      actions={
        canWrite(user?.role) && (
          <Button size="sm" onClick={() => setAdding(true)}>
            Ajouter
          </Button>
        )
      }
    >
      {error ? (
        <ErrorState message={error.message} onRetry={reload} />
      ) : loading || !data ? (
        <LoadingState />
      ) : data.data.length === 0 ? (
        <EmptyState title="Aucune application sur ce serveur" />
      ) : (
        <ApplicationsTable
          applications={data.data}
          role={user?.role}
          showServer={false}
          onChange={changed}
        />
      )}

      {adding && (
        <ApplicationFormModal
          serverId={serverId}
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            changed();
          }}
        />
      )}
    </Card>
  );
}

function BackLink() {
  return (
    <Link
      href="/servers"
      className="mb-4 inline-block text-sm text-muted-foreground hover:text-foreground"
    >
      ← Tous les serveurs
    </Link>
  );
}
