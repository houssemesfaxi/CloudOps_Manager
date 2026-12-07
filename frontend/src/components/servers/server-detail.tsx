"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ApplicationFormModal } from "@/components/applications/application-form-modal";
import { ApplicationsTable } from "@/components/applications/applications-table";
import { useAuth } from "@/components/auth/auth-provider";
import { StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, StatCard } from "@/components/ui/card";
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
import { formatDateTime, formatPercent } from "@/lib/format";
import { canWrite, isAdmin } from "@/lib/permissions";
import type {
  Application,
  MetricPoint,
  Paginated,
  Server,
  ServerStatus,
  Uptime,
} from "@/types/api";
import { ServerFormModal } from "./server-form-modal";
import { SERVER_STATUSES } from "./server-labels";

/** Same rhythm as the backend scheduler (METRICS_INTERVAL_SECONDS = 30). */
const REFRESH_MS = 30_000;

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

/**
 * Latest CPU/RAM and uptime over 24 h (step 10 API), refreshed every 30 s.
 * The charts come with step 17.
 */
function LiveUsage({ server }: { server: Server }) {
  const base = `/monitoring/servers/${server.id}`;
  const latest = useApi<MetricPoint>(`${base}/latest`, {
    refreshInterval: REFRESH_MS,
  });
  const uptime = useApi<Uptime>(`${base}/uptime`, {
    refreshInterval: REFRESH_MS,
  });

  // 404 on /latest = no measure yet: not an error to show.
  const metric = latest.error?.status === 404 ? undefined : latest.data;
  const noMeasure = latest.error?.status === 404;
  const planned =
    server.status === "STOPPED" || server.status === "MAINTENANCE";

  return (
    <div className="mb-4">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          label="CPU"
          value={metric ? formatPercent(metric.cpuUsage) : "—"}
          hint={metric && `Mesuré le ${formatDateTime(metric.recordedAt)}`}
        />
        <StatCard
          label="RAM"
          value={metric ? formatPercent(metric.ramUsage) : "—"}
        />
        <StatCard
          label="État à la dernière mesure"
          value={metric ? (metric.isUp ? "En marche" : "Injoignable") : "—"}
        />
        <StatCard
          label="Disponibilité (24 h)"
          value={formatPercent(uptime.data?.uptimePercent)}
          hint={
            uptime.data &&
            `${uptime.data.upMeasures} / ${uptime.data.totalMeasures} mesures en marche`
          }
        />
      </div>
      {(noMeasure || planned) && (
        <p className="mt-2 text-xs text-muted-foreground">
          {planned
            ? "Serveur arrêté ou en maintenance : arrêt prévu, aucune mesure n’est enregistrée et la disponibilité n’est pas affectée."
            : "Aucune mesure pour l’instant : la première arrive dans les 30 secondes."}
        </p>
      )}
    </div>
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
